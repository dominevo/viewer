import Foundation

// The three Devices widgets as PRESETS of the widget engine (planning#1399): one JSON document per kind and density, the
// same document a hub preset is, drawn by the one interpreter. There is no Devices renderer. A device is one item of the
// `device-tiles` source (`WidgetTileItems` fills its fields); the tree only decides where each field goes.
//
//   Device         one device, small, medium and large (large: every value and every control)
//   Devices grid   cells: medium 2, large 6 (8 when tight); Compact 8 on medium, 16 on large
//   Devices list   wide rows `row[icon, column[name, state], spacer, controls]`: medium 2, large 6
//
// Extended draws the controls (at most two per device, from `DeviceTile.secondary`); Compact draws icon, name and state, and
// a tap runs the primary action. The chart is not here: it arrives with the series source (Phase 5).

public enum DevicesWidgetKind: String, CaseIterable, Sendable {
  case single, grid, list

  /// The size classes the kind offers.
  public var families: [WidgetSizeClass] { self == .single ? [.small, .medium, .large] : [.medium, .large] }
}

public enum DevicesDensity: String, Codable, CaseIterable, Sendable {
  case compact, extended
}

/// What a person picks in the widget's settings, and nothing else.
public struct WidgetDevicesOptions: Equatable, Sendable {
  /// The words over the devices; empty draws no header at all.
  public let title: String
  public let deviceIds: [Int]
  public let density: DevicesDensity
  public let accent: CalendarTint
  /// The role whose fill tints the whole widget; nil is the system background.
  public let background: CalendarTint?
  /// At least one shown device is composite and its item carries its values (`DeviceValueRows.apply`): the Device widget
  /// lays them out as rows, a list row draws them as a line after the name, a grid cell as a second line. False draws
  /// exactly the layouts that existed before.
  public let compositeValues: Bool

  public init(
    title: String = "", deviceIds: [Int] = [], density: DevicesDensity = .extended, accent: CalendarTint = .primary,
    background: CalendarTint? = nil, compositeValues: Bool = false
  ) {
    self.compositeValues = compositeValues
    self.title = title
    self.deviceIds = deviceIds
    self.density = density
    self.accent = accent
    self.background = background
  }

  /// More devices than a roomy large grid holds: the grid packs eight cells instead of six.
  public var tight: Bool { deviceIds.count > WidgetDevicesPresets.roomyLargeCells }
}

public enum WidgetDevicesPresets {
  /// The source key every Devices tree reads, and the record that carries the empty-state words.
  public static let sourceKey = "d"
  public static let hintKey = "hint"
  public static let hintField = "empty"

  static let roomyLargeCells = 6

  /// The catalogue key of the Remote button's glyph (`REMOTE_CONTROL_KEY`, written into `CatalogIcons` by the generator).
  static let remoteGlyph = "remote-control"

  public static func design(kind: DevicesWidgetKind, options: WidgetDevicesOptions) -> WidgetDesign {
    // The preset is data this file wrote: a failure here is a bug the specs catch, never a runtime state.
    guard let design = try? JSONDecoder.widget().decode(WidgetDesign.self, from: Data(document(kind: kind, options: options).utf8))
    else { return WidgetDesign(id: "devices-\(kind.rawValue)", name: options.title, families: [], sources: [], sizes: [:]) }
    return design
  }

  /// The preset as the JSON document the hub stores.
  public static func document(kind: DevicesWidgetKind, options: WidgetDevicesOptions) -> String {
    let families = kind.families
    let trees = families.map { "\"\($0.rawValue)\":\(tree(kind, $0, options))" }.joined(separator: ",")
    let ids = options.deviceIds.map(String.init).joined(separator: ",")
    let name = options.title.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
    return """
      {"version":2,"place":"home","id":"devices-\(kind.rawValue)","name":"\(name)",
       "families":[\(families.map { "\"\($0.rawValue)\"" }.joined(separator: ","))],
       "sources":[{"key":"\(sourceKey)","kind":"device-tiles","deviceIds":[\(ids)],"limit":\(limit(kind, families, options))}],
       "style":{"colorRole":"\(options.accent.rawValue)"},"tap":"open-app",
       "sizes":{\(trees)}}
      """
  }

  // MARK: How many

  static func shown(_ kind: DevicesWidgetKind, _ size: WidgetSizeClass, _ options: WidgetDevicesOptions) -> Int {
    let compact = options.density == .compact
    switch (kind, size) {
    case (.single, _): return 1
    case (.grid, .medium): return compact ? 8 : 2
    case (.grid, _): return compact ? 16 : (options.tight ? 8 : roomyLargeCells)
    case (.list, .medium): return 2
    case (.list, _): return 6
    }
  }

  /// What the source reads: the most any of the kind's sizes shows.
  private static func limit(_ kind: DevicesWidgetKind, _ families: [WidgetSizeClass], _ options: WidgetDevicesOptions) -> Int {
    families.map { shown(kind, $0, options) }.max() ?? 1
  }

  // MARK: Trees

  private static func tree(_ kind: DevicesWidgetKind, _ size: WidgetSizeClass, _ options: WidgetDevicesOptions) -> String {
    let count = shown(kind, size, options)
    let extended = options.density == .extended
    let list: String
    switch kind {
    case .single:
      list = options.compositeValues && size != .large ? composite(size) : single(size, extended: extended, values: options.compositeValues)
    case .grid: list = grid(count: count, extended: extended, values: options.compositeValues)
    case .list: list = rows(count: count, extended: extended, values: options.compositeValues)
    }
    guard !options.title.isEmpty else { return list }
    return """
      {"kind":"column","space":"xs","grow":true,"stretch":true,"children":[
       {"kind":"text","bind":"design.name","size":"m","weight":"semibold","ink":"accent"},
       \(list)]}
      """
  }

  private static let empty = #"{"kind":"text","bind":"\#(hintKey).\#(hintField)","size":"s","ink":"muted","lines":2}"#

  private static func listNode(count: Int, cols: Int = 1, space: String, item: String) -> String {
    """
    {"kind":"list","of":"\(sourceKey).items","axis":"column","space":"\(space)","limit":\(count),"cols":\(cols),"even":true,
     "grow":true,"stretch":true,"item":\(item),"empty":\(empty)}
    """
  }

  private static func icon(_ size: String) -> String { #"{"kind":"icon","bind":"$.icon","size":"\#(size)","ink":"tone"}"# }

  private static func name(_ size: String) -> String {
    #"{"kind":"text","bind":"$.name","size":"\#(size)","weight":"semibold","shrink":true}"#
  }

  private static func state(_ size: String) -> String {
    #"{"kind":"text","bind":"$.stateText","size":"\#(size)","ink":"muted","shrink":true}"#
  }

  /// A tap on the head of a device (its icon, name and state) runs the primary action; a device with none draws it inert.
  private static func tap(_ child: String) -> String {
    #"{"kind":"button","action":"device.run","bind":"$.primary","child":\#(child)}"#
  }

  private static let controls = #"{"kind":"controls","bind":"$.controls","size":"s"}"#

  /// The Remote button of a device whose hero offers a remote (planning#1416): drawn only when the tile says `remote`, it
  /// opens the app's remote for that device. The glyph is the catalogue's `remote-control`; `labelled` adds the word.
  private static func remote(labelled: Bool = false) -> String {
    let glyph = #"{"kind":"icon","key":"\#(remoteGlyph)","size":"m","ink":"tone"}"#
    let word = #"{"kind":"text","bind":"$.remoteLabel","size":"xs","ink":"muted","lines":1}"#
    let face = labelled ? #"{"kind":"row","space":"xs","align":"center","children":[\#(glyph),\#(word)]}"# : glyph
    return #"{"kind":"column","showIf":"$.remote","children":[{"kind":"button","action":"device.remote","bind":"$.remoteTarget","child":\#(face)}]}"#
  }

  /// The soft tone-filled box every device sits in.
  private static func cell(pad: String, align: String = "start", _ children: [String]) -> String {
    """
    {"kind":"column","space":"xs","pad":"\(pad)","align":"\(align)","fill":"tone","soft":true,"shape":"rect","grow":true,
     "stretch":true,"children":[\(children.joined(separator: ","))]}
    """
  }

  // MARK: Device

  /// The large Device: the head (glyph, name, state), then every value of a composite in two columns, then every control
  /// the tile carries (`WidgetTileItems.item(allControls:)`). A device with many actions (a fan) and a composite with many
  /// values both have the room; a device with neither draws the head and the controls at the bottom.
  private static func large(extended: Bool, values: Bool) -> String {
    let head = tap(
      #"{"kind":"row","space":"m","align":"center","children":[\#(icon("xxl")),{"kind":"column","grow":true,"space":"none","children":[\#(name("xl")),\#(state("m"))]}]}"#)
    // The values sit top-aligned under the head at a fixed spacing; the spacer takes the rest, so the controls stay at the bottom.
    let body =
      [head, remote(labelled: true)] + (values ? [valueList(count: DeviceValueRows.capacity(.large), cols: 2, roomy: true)] : []) + [#"{"kind":"spacer"}"#]
      + (extended ? [controls] : [])
    return listNode(count: 1, space: "none", item: #"{"kind":"column","space":"m","grow":true,"stretch":true,"children":[\#(body.joined(separator: ","))]}"#)
  }

  private static func single(_ size: WidgetSizeClass, extended: Bool, values: Bool = false) -> String {
    if size == .large { return large(extended: extended, values: values) }
    let controlled = extended ? [controls] : []
    if size == .small {
      let head = tap(#"{"kind":"column","space":"none","children":[\#(name("m")),\#(state("s"))]}"#)
      let body = [#"{"kind":"row","children":[\#(icon("xl")),{"kind":"spacer"},\#(remote())]}"#, #"{"kind":"spacer"}"#, head] + controlled
      return listNode(count: 1, space: "none", item: #"{"kind":"column","space":"xs","grow":true,"stretch":true,"children":[\#(body.joined(separator: ","))]}"#)
    }
    let head = tap(#"{"kind":"column","space":"xs","children":[\#(icon("xl")),\#(name("l")),\#(state("s"))]}"#)
    let body = [#"{"kind":"column","grow":true,"children":[\#(head),\#(remote(labelled: true))]}"#] + controlled
    return listNode(count: 1, space: "none", item: #"{"kind":"row","space":"m","align":"center","grow":true,"stretch":true,"children":[\#(body.joined(separator: ","))]}"#)
  }

  // MARK: Composite device

  /// One `label ... reading` line of a composite device.
  private static func valueRow(_ size: String) -> String {
    #"{"kind":"row","space":"s","align":"center","children":[{"kind":"text","bind":"$.label","size":"\#(size)","ink":"muted","shrink":true},{"kind":"spacer"},{"kind":"text","bind":"$.reading","size":"\#(size)","weight":"semibold","shrink":true}]}"#
  }

  /// `roomy`: the large Device, whose values are drawn in the larger type, top-aligned at a fixed spacing (never stretched).
  private static func valueList(count: Int, cols: Int, roomy: Bool = false) -> String {
    """
    {"kind":"list","of":"$.values","axis":"column","space":"\(cols > 1 ? "m" : "xs")","limit":\(count),"cols":\(cols)\(roomy ? "" : ",\"grow\":true"),
     "item":\(valueRow(roomy ? "l" : "xs"))}
    """
  }

  /// A device that offers several values (a weather station): its icon and name, then as many of its values as the size
  /// holds, in the hub's order. Small stacks them under the name; medium puts them in two columns beside it.
  private static func composite(_ size: WidgetSizeClass) -> String {
    let count = DeviceValueRows.capacity(size)
    if size == .small {
      let head = tap(#"{"kind":"row","space":"s","align":"center","children":[\#(icon("m")),\#(name("s"))]}"#)
      return listNode(count: 1, space: "none", item: #"{"kind":"column","space":"xs","grow":true,"stretch":true,"children":[\#(head),\#(remote()),\#(valueList(count: count, cols: 1))]}"#)
    }
    let head = tap(#"{"kind":"column","space":"xs","children":[\#(icon("xl")),\#(name("l"))]}"#)
    let body = [#"{"kind":"column","grow":true,"children":[\#(head),\#(remote(labelled: true))]}"#, #"{"kind":"column","grow":true,"children":[\#(valueList(count: count, cols: 2))]}"#]
    return listNode(count: 1, space: "none", item: #"{"kind":"row","space":"m","align":"center","grow":true,"stretch":true,"children":[\#(body.joined(separator: ","))]}"#)
  }

  // MARK: Grid

  /// The second line of a cell whose widget has composite devices: the device's values after the primary one, compact.
  private static func valueLine(_ size: String) -> String {
    #"{"kind":"text","bind":"$.valueLine","size":"\#(size)","ink":"muted","lines":1,"shrink":true}"#
  }

  private static func grid(count: Int, extended: Bool, values: Bool) -> String {
    if extended {
      // Roomy cells draw the large head; the packed eight keep the small one so the controls still fit under it. A cell
      // keeps its content height (the list lays its rows out at natural height) and nothing in it grows: head and controls
      // sit together at the top, the spare height of the widget stays empty below the rows.
      let packed = count > WidgetDevicesPresets.roomyLargeCells
      let (iconSize, nameSize, stateSize) = packed ? ("l", "s", "xs") : ("xl", "m", "s")
      let head = tap(
        #"{"kind":"row","space":"s","align":"center","children":[\#(icon(iconSize)),{"kind":"column","grow":true,"space":"none","children":[\#(name(nameSize)),\#(state(stateSize))]}]}"#)
      let second = values ? [valueLine(packed ? "xxs" : "xs")] : []
      return listNode(count: count, cols: 2, space: "xs", item: cell(pad: "xs", [head, remote()] + second + [controls]))
    }
    // One alignment for icon, name and state; a long name ends in an ellipsis on its one line, never clipped.
    let compactName = #"{"kind":"text","bind":"$.name","size":"xs","weight":"semibold","lines":1}"#
    let compactState = #"{"kind":"text","bind":"$.stateText","size":"xxs","ink":"muted","lines":1}"#
    let head = tap(#"{"kind":"column","space":"none","align":"center","children":[\#(icon("m")),\#(compactName),\#(compactState)]}"#)
    return listNode(count: count, cols: 4, space: "xs", item: cell(pad: "xs", align: "center", [head, remote()] + (values ? [valueLine("xxs")] : [])))
  }

  // MARK: List

  /// A wide row: `row[icon, column[name, state], spacer, controls]`; the head is the tap target, the controls sit apart.
  private static func rows(count: Int, extended: Bool, values: Bool) -> String {
    // A widget with composite devices draws `line` after the name: their values joined, or a plain device's state.
    let second = values ? state("xs").replacingOccurrences(of: "$.stateText", with: "$.line") : state("xs")
    let head = tap(
      #"{"kind":"row","space":"s","align":"center","children":[\#(icon("l")),{"kind":"column","space":"none","children":[\#(name("s")),\#(second)]}]}"#)
    // No spacer: the controls take the rest of the row, so the segments are as wide as the room allows.
    let children = [head, remote()] + (extended ? [controls] : [])
    let row = """
      {"kind":"row","space":"s","align":"center","pad":"xs","fill":"tone","soft":true,"shape":"rect","grow":true,"stretch":true,
       "children":[\(children.joined(separator: ","))]}
      """
    return listNode(count: count, space: "xs", item: row)
  }
}

extension WidgetData {
  /// The words an empty Devices widget draws (`hint.empty`): why there is nothing to show, supplied by the host.
  public func with(devicesHint text: String) -> WidgetData {
    var next = self
    next.records[WidgetDevicesPresets.hintKey] = [WidgetDevicesPresets.hintField: .text(text)]
    return next
  }
}
