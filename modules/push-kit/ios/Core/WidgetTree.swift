import Foundation

// The widget tree (planning#1399): what one size class of a design draws, as DATA. A tree is a closed set of primitives
// (containers and leaves) whose sizes, spacing and colours are tokens, never numbers or hex. It is platform neutral on
// purpose (the web dashboard reads the same document); the one SwiftUI host paints what `WidgetInterpreter` resolves.
// Decoding is lenient: a word this build does not know becomes a default token, an unknown node kind becomes a notice
// node, and a tree beyond the bounds is cut (WidgetKit has a memory budget).

public enum WidgetBounds {
  public static let maxDepth = 8
  public static let maxNodes = 64
  /// The items a `timeline` lays out.
  public static let maxTimelineItems = 24
  /// Mirrors `WIDGET_MAX_LIST_LIMIT` in @dominevo/types (16: a compact large grid shows sixteen cells).
  public static let maxListLimit = 16
  public static let maxGridCols = 7
}

/// What `bounded(report:)` cut: nodes past the depth bound and nodes past the node budget (a dropped subtree counts
/// every node in it). A drop nobody can see reads as "never happened", so a design logs this once per size class.
public struct WidgetBoundsReport: Equatable, Sendable {
  public var droppedForDepth = 0
  public var droppedForBudget = 0

  public init() {}

  public var isEmpty: Bool { droppedForDepth == 0 && droppedForBudget == 0 }
}

// MARK: Tokens

public enum WidgetSpace: String, Codable, Sendable { case none, xs, s, m, l, xl }
/// `xxs` is the smallest text: the lines inside a dense grid cell (a month day), where `xs` is a heading.
public enum WidgetSize: String, Codable, Sendable {
  case xxs, xs, s, m, l, xl, xxl, display
  /// The two sizes only a level cell draws with (planning#1417): a cell's name at 13 pt and its second line at 11 pt. A design
  /// never carries them (the hub's schema has the eight above), so they are refused on decode.
  case title, label

  var isLevelOnly: Bool { self == .title || self == .label }

  public init(from decoder: Decoder) throws {
    let raw = try decoder.singleValueContainer().decode(String.self)
    guard let size = WidgetSize(rawValue: raw), !size.isLevelOnly else {
      throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "unknown size \(raw)"))
    }
    self = size
  }
}
public enum WidgetWeight: String, Codable, Sendable { case regular, medium, semibold }
public enum WidgetAxis: String, Codable, Sendable { case row, column }
public enum WidgetAlign: String, Codable, Sendable { case start, center, end, baseline }
public enum WidgetShape: String, Codable, Sendable { case rect, circle, capsule }
/// `ring` is the arc open at the bottom (270 degrees, and `GaugeFace.sweep` where it is a whole round face), `full` the closed
/// 360 degree ring, `bar` a plain bar and `zones` a bar split at the range's thresholds with a knob at the value.
public enum WidgetGaugeStyle: String, Codable, Sendable { case ring, bar, full, zones }
/// How a gauge's colour scale paints: `gradient` blends along the whole range (the fill's end shows where the value
/// sits); `value` is one solid colour taken from the scale at the value's position.
public enum WidgetGaugeScaleMode: String, Codable, Sendable { case gradient, value }

/// A gauge's colour scale: palette role NAMES (resolved through `PaletteRole.named`, never a colour), a start, an optional
/// middle and an end. A scale this build cannot read is nil on the node.
public struct WidgetGaugeScale: Equatable, Sendable, Codable {
  public let mode: WidgetGaugeScaleMode
  public let from: String
  public let mid: String?
  public let to: String

  public init(mode: WidgetGaugeScaleMode, from: String, mid: String? = nil, to: String) {
    self.mode = mode
    self.from = from
    self.mid = mid
    self.to = to
  }
}

public enum WidgetSparklineStyle: String, Codable, Sendable { case line, area, extremes, bars }
public enum WidgetBackground: String, Codable, Sendable { case surface, accent, picture, none }

/// The palette roles a node may be inked with, and the three inks that come from the data (`accent`: the design's role,
/// `tone`: the bound tile's tone, `data`: a colour the bound item carries).
public enum WidgetInk: String, Codable, Sendable {
  case foreground, muted, subtle, primary, success, warning, danger, info, heat, live, favourite, onPicture
  case accent, tone, data
  /// The ink on the calendar's accent circle: white on the primary accent, the role's `on` ink on any other.
  case onAccent
  /// A weather icon in its own tones (sun, cloud, rain): it colours an `icon` node, and reads as the foreground anywhere else.
  case sky
  /// The ink the palette pairs with the bound item's tone fill (a selected chip's label), and with the design's accent.
  case toneOn, accentOn
}

/// What a tap on a button does; the host maps it to an App Intent.
public enum WidgetAction: String, Codable, Sendable {
  case calendarPrevious = "calendar.previous"
  case calendarNext = "calendar.next"
  case calendarToday = "calendar.today"
  /// Runs the command the button's `bind` names (a device command, from data).
  case deviceRun = "device.run"
  /// Opens the device the bound command addresses.
  case deviceOpen = "device.open"
  /// Opens the remote of the device the bound command addresses (planning#1416).
  case deviceRemote = "device.remote"

  /// A device action acts on a command, so it needs a `bind`; a calendar action takes none.
  public var needsBind: Bool { self == .deviceRun || self == .deviceOpen || self == .deviceRemote }
}

extension WidgetInk {
  /// The palette role an ink names; nil for the inks that are not a role (foreground, muted, the data inks...).
  var paletteRole: PaletteRole? {
    switch self {
    case .primary: return .primary
    case .success: return .success
    case .warning: return .warning
    case .danger: return .danger
    case .info: return .info
    case .heat: return .heat
    case .live: return .live
    case .favourite: return .favourite
    default: return nil
    }
  }
}

extension KeyedDecodingContainer {
  /// A token that falls to `fallback` when absent or a word this build does not know.
  func token<T: Decodable>(_ key: Key, _ fallback: T) -> T {
    (try? decodeIfPresent(T.self, forKey: key)).flatMap { $0 } ?? fallback
  }

  func optionalToken<T: Decodable>(_ key: Key) -> T? { (try? decodeIfPresent(T.self, forKey: key)).flatMap { $0 } }
}

// MARK: Nodes

/// What every container shares. `fillBind` / `dim` read a field of the bound item.
public struct WidgetBox: Equatable, Sendable {
  public var pad: WidgetSpace = .none
  public var fill: WidgetInk?
  public var fillBind: String?
  /// The fill is drawn soft (a tint over the surface), not solid.
  public var soft = false
  public var outline: WidgetInk?
  public var shape: WidgetShape = .rect
  public var grow = false
  /// A flag field: when it is false the node is drawn dimmed.
  public var dimUnless: String?
  /// The node takes the space left on the PARENT's cross axis too, so a list of rows fills the height it is given.
  public var stretch = false
  /// A flag field: the fill is drawn only while it is true (today's circle).
  public var fillIf: String?
  /// A flag field: the node is drawn only while it is true. False (or absent) leaves it out of the draw. A hidden node is
  /// not drawn but is still counted in the bound (the bound runs on the static tree).
  public var showIf: String?
  /// A text field of the bound item that names where a tap on the node lands (`day:2026-12-19`, `event:<id>`): the host
  /// wraps the node in a link. Absent in every design saved before it existed, which then links nothing.
  public var linkBind: String?
  /// The node's content is the part of a calendar that an arrow's intent replaces: the host draws it dimmed while one runs.
  public var dimWhileBusy = false
  /// A list only, notification content only: a line between the items actually shown (none at either end).
  public var divided = false
  /// A list only, notification content only (planning#1550): the list turns pages of `limit` rows, and this names it among
  /// the lists of the content (`WidgetDecodeGuard.pagedKey`), so its page is found again when the content is read again.
  public var pagedKey: String?

  public init() {}

  init(_ container: KeyedDecodingContainer<WidgetNode.Key>) {
    linkBind = container.optionalToken(.linkBind)
    dimWhileBusy = container.token(.dimWhileBusy, false)
    showIf = container.optionalToken(.showIf)
    stretch = container.token(.stretch, false)
    fillIf = container.optionalToken(.fillIf)
    pad = container.token(.pad, WidgetSpace.none)
    fill = container.optionalToken(.fill)
    fillBind = container.optionalToken(.fillBind)
    soft = container.token(.soft, false)
    outline = container.optionalToken(.outline)
    shape = container.token(.shape, WidgetShape.rect)
    grow = container.token(.grow, false)
    dimUnless = container.optionalToken(.dimUnless)
  }
}

public struct WidgetTextStyle: Equatable, Sendable {
  public var size: WidgetSize = .m
  public var weight: WidgetWeight = .regular
  public var ink: WidgetInk = .foreground
  public var inkBind: String?
  public var lines = 1
  public var shrink = false
  /// The text takes the space left in its row (a header cell per column) and sits at `align` inside it.
  public var grow = false
  public var align: WidgetAlign = .start
  /// A reserved width in characters of the text's own size (a week-number column the header shares), 0 = the text's own.
  public var width = 0

  public init() {}

  init(_ container: KeyedDecodingContainer<WidgetNode.Key>) {
    grow = container.token(.grow, false)
    align = container.token(.align, WidgetAlign.start)
    width = min(max(container.token(.width, 0), 0), 12)
    size = container.token(.size, WidgetSize.m)
    weight = container.token(.weight, WidgetWeight.regular)
    ink = container.token(.ink, WidgetInk.foreground)
    inkBind = container.optionalToken(.inkBind)
    lines = min(max(container.token(.lines, 1), 1), 4)
    shrink = container.token(.shrink, false)
  }
}

/// The bounds enforced WHILE a tree is decoded (planning#1399): a decoder carrying one of these in its `userInfo`
/// (`JSONDecoder.widget()`) refuses a node past the depth or the node budget before reading its children, so a hostile
/// document never builds the tree it then has to cut. `reset()` starts the budget of the next size class.
public final class WidgetDecodeGuard: @unchecked Sendable {
  private var depth = 0
  private var nodes = 0
  /// Nodes the decoder was asked for, and the ones it refused (diagnostics and specs).
  public private(set) var visited = 0
  public private(set) var refused = 0
  /// Elements a document had where a node, an item, an overflow, an empty or a centre could not be read: the widget path
  /// drops them as it always did; a notification content (planning#1502) refuses the whole document when there is one.
  public private(set) var malformed = 0

  public init() {}

  func noteMalformed() { malformed += 1 }

  private var pagedLists: [String: Int] = [:]

  /// The name of the next paged list over `collection`: the collection itself, and its turn when the content pages the same
  /// one again. Two lists of a content never share a name, and the same content read again gives the same names.
  func pagedKey(_ collection: String) -> String {
    let turn = (pagedLists[collection] ?? 0) + 1
    pagedLists[collection] = turn
    return turn == 1 ? collection : "\(collection)#\(turn)"
  }

  func reset() {
    depth = 0
    nodes = 0
    pagedLists = [:]
  }

  /// True when the node may be read; the caller then owes a `leave()`.
  func enter() -> Bool {
    visited += 1
    guard depth < WidgetBounds.maxDepth, nodes < WidgetBounds.maxNodes else {
      refused += 1
      return false
    }
    depth += 1
    nodes += 1
    return true
  }

  func leave() { depth -= 1 }
}

extension CodingUserInfoKey {
  public static let widgetGuard = CodingUserInfoKey(rawValue: "dominevo.widget.decode.guard")!
  /// The `PushKitLog` a design writes its dropped-node warning to (the default log when absent).
  public static let widgetLog = CodingUserInfoKey(rawValue: "dominevo.widget.decode.log")!
  /// Set (to `true`) by the notification content's decoder: the content-only vocabulary (`divider`, `divided`, `paged`) is read.
  /// Absent, a widget or watch design that spells one of them gets today's answer: an unknown kind, an unknown field.
  public static let widgetContent = CodingUserInfoKey(rawValue: "dominevo.widget.decode.content")!
}

extension JSONDecoder {
  /// The decoder the widget documents are read with: the tree bounds are enforced as it goes. `log` is where a design
  /// that had nodes cut says so (specs pass a fixture store).
  public static func widget(log: PushKitLog? = nil) -> JSONDecoder {
    let decoder = JSONDecoder()
    decoder.userInfo[.widgetGuard] = WidgetDecodeGuard()
    if let log { decoder.userInfo[.widgetLog] = log }
    return decoder
  }
}

/// Where a node sits in a level's Row (planning#1417): the slots the Row has, named by the hub's projector.
public enum WidgetSlot: String, Codable, Sendable { case icon, name, state, value, action }

/// What a level design says about a node's place when the room is short (planning#1417): a droppable node has a `priority`
/// (lower = more important, ties drop from the end), a node that is never dropped says `keep`, and a Row names the `slot`
/// a node fills. A node carries a priority or `keep`, never both (the hub's schema refuses it; so does this decoder).
public struct WidgetNodeMeta: Equatable, Sendable {
  public static let maxPriority = 255
  public let priority: Int?
  public let keep: Bool
  public let slot: WidgetSlot?

  public init(priority: Int? = nil, keep: Bool = false, slot: WidgetSlot? = nil) {
    self.priority = priority
    self.keep = keep
    self.slot = slot
  }

  var isEmpty: Bool { priority == nil && !keep && slot == nil }

  /// The meta a node's document says, nil when it says something the schema refuses (both words, a priority out of range, a
  /// slot this build does not know): such a node is the notice, never half-read.
  static func read(_ container: KeyedDecodingContainer<WidgetNode.Key>) -> WidgetNodeMeta? {
    var priority: Int?
    if container.contains(.priority), !((try? container.decodeNil(forKey: .priority)) ?? false) {
      guard let value = try? container.decode(Int.self, forKey: .priority), (0...maxPriority).contains(value) else { return nil }
      priority = value
    }
    let keep = container.token(.keep, false)
    var slot: WidgetSlot?
    if container.contains(.slot), !((try? container.decodeNil(forKey: .slot)) ?? false) {
      guard let word = try? container.decode(WidgetSlot.self, forKey: .slot) else { return nil }
      slot = word
    }
    guard !(keep && priority != nil) else { return nil }
    return WidgetNodeMeta(priority: priority, keep: keep, slot: slot)
  }

  func encode(to container: inout KeyedEncodingContainer<WidgetNode.Key>) throws {
    try container.encodeIfPresent(priority, forKey: .priority)
    if keep { try container.encode(true, forKey: .keep) }
    try container.encodeIfPresent(slot, forKey: .slot)
  }
}

public indirect enum WidgetNode: Equatable, Sendable {
  case stack(axis: WidgetAxis, space: WidgetSpace, align: WidgetAlign, box: WidgetBox, children: [WidgetNode])
  case grid(cols: Int, space: WidgetSpace, box: WidgetBox, children: [WidgetNode])
  /// `cols` > 1 lays the items out in that many columns (a grid of cells); `even` keeps every row at the height of its
  /// tallest cell's content, so a cell never stretches: the rows are packed from the top and the spare height stays empty
  /// below them. Only rows that do not fit in the room share it equally (planning#1430).
  case list(
    of: String, axis: WidgetAxis, space: WidgetSpace, limit: Int, cols: Int, even: Bool, box: WidgetBox, item: WidgetNode,
    overflow: WidgetNode?, empty: WidgetNode?)
  case spacer
  case text(text: String?, bind: String?, style: WidgetTextStyle)
  case icon(key: String?, bind: String?, size: WidgetSize, ink: WidgetInk)
  case value(bind: String, unit: String?, size: WidgetSize, weight: WidgetWeight, ink: WidgetInk)
  /// `marker`: a dot at the end of the value arc (the arc styles).
  case gauge(
    bind: String, style: WidgetGaugeStyle, size: WidgetSize, ink: WidgetInk, center: WidgetNode?, marker: Bool = false,
    scale: WidgetGaugeScale? = nil)
  case sparkline(bind: String, ink: WidgetInk, size: WidgetSize, style: WidgetSparklineStyle = .line)
  case image(bind: String)
  case deviceTile(bind: String)
  /// `bind` is an item path to a `.command` field; a device action requires it, a calendar action has none.
  case button(action: WidgetAction, bind: String?, child: WidgetNode)
  /// The item's control strip (`bind` to a `.controls` field), drawn in `size`.
  case controls(bind: String, size: WidgetSize)
  case swatch(ink: WidgetInk, size: WidgetSize)
  /// A hairline across the parent's cross axis, notification content only: the renderer picks colour, thickness and inset.
  case divider
  /// Items with a `start` and an `end` on one numeric axis (`from`...`to`, in the unit the source chose: minutes of a day,
  /// seconds of a run), laid out in lanes where they overlap, with gridline `ticks` (`at`, `label`) and a `now` marker.
  /// Every name is a bind path; nothing in it knows what the axis measures.
  case timeline(of: String, ticks: String?, from: String, to: String, now: String?, size: WidgetSize)
  /// Appointments with their times in one column (`of`: `time`, `title`, `now`, `later`) and titles without a time beside them
  /// (`side`: `title`). The sizes follow the number of rows (`DrawSchedule`); `empty` is drawn when there are neither.
  /// `lines` is the lock screen calendar's own writing (`ScheduleLines`: the side titles, with their `lead`, then share the
  /// last row); absent, or a word this build does not know, draws the two columns.
  case schedule(of: String, side: String?, empty: WidgetNode?, lines: ScheduleLines? = nil)
  /// Up to seven equal `cells` in a row, each drawn from `item`, and bars under them (`of`: `title`, `color`, `from`, `to`,
  /// `opens`, `closes`) that cover one cell or several (`DrawSpans`). A cell's `link` is the address of its whole column.
  case spans(cells: String, of: String, item: WidgetNode)
  /// A node with its level meta (priority / keep / slot). Never nested, never costs a node of the budget or a level of depth:
  /// it is the same node, with a note on how to drop it. Only a level interpreter reads the note.
  case tagged(WidgetNodeMeta, WidgetNode)
  /// A kind this build does not know: drawn as the notice.
  case unsupported(String)

  enum Key: String, CodingKey {
    case kind, children, space, align, cols, of, axis, limit, item, overflow, empty, text, bind, key, size, weight, ink, inkBind
    case lines, shrink, unit, style, center, action, child, pad, fill, fillBind, soft, outline, shape, grow, dimUnless
    case ticks, from, to, now, stretch, fillIf, width, even, showIf, marker, scale, priority, keep, slot, linkBind, dimWhileBusy
    case divided, paged, side, cells
  }
}

extension WidgetNode: Decodable {
  public init(from decoder: Decoder) throws {
    let plain = try WidgetNode(plain: decoder)
    let container = try decoder.container(keyedBy: Key.self)
    if case .unsupported = plain {
      self = plain
    } else if let meta = WidgetNodeMeta.read(container) {
      self = meta.isEmpty ? plain : .tagged(meta, plain)
    } else {
      self = .unsupported("meta")
    }
  }

  /// The node itself, without the level meta.
  private init(plain decoder: Decoder) throws {
    // Without a guard (a plain decoder) the coding path still stops a runaway descent; `bounded()` does the rest.
    let state = decoder.userInfo[.widgetGuard] as? WidgetDecodeGuard
    let admitted = state?.enter() ?? (decoder.codingPath.count <= 6 * WidgetBounds.maxDepth)
    guard admitted else {
      self = .unsupported("limit")
      return
    }
    defer { if state != nil { state?.leave() } }
    let container = try decoder.container(keyedBy: Key.self)
    let kind = try container.decode(String.self, forKey: .kind)
    let forContent = decoder.userInfo[.widgetContent] as? Bool == true
    // An element that cannot be read is dropped (the widget path), and counted so a content can refuse the whole document.
    func children() -> [WidgetNode] {
      guard container.contains(.children), !((try? container.decodeNil(forKey: .children)) ?? false) else { return [] }
      do { return try container.decode([WidgetNode].self, forKey: .children) } catch {
        state?.noteMalformed()
        return []
      }
    }
    func node(_ key: Key) -> WidgetNode? {
      do { return try container.decodeIfPresent(WidgetNode.self, forKey: key) } catch {
        state?.noteMalformed()
        return nil
      }
    }
    let space: WidgetSpace = container.token(.space, .none)
    switch kind {
    case "row", "column":
      self = .stack(
        axis: kind == "row" ? .row : .column, space: space, align: container.token(.align, WidgetAlign.start),
        box: WidgetBox(container), children: children())
    case "grid":
      self = .grid(
        cols: min(max(container.token(.cols, 1), 1), WidgetBounds.maxGridCols), space: space, box: WidgetBox(container),
        children: children())
    case "list":
      guard let of: String = container.optionalToken(.of), let item = node(.item) else {
        self = .unsupported(kind)
        return
      }
      var listBox = WidgetBox(container)
      if forContent {
        listBox.divided = container.token(.divided, false)
        if container.token(.paged, false) { listBox.pagedKey = state?.pagedKey(of) ?? of }
      }
      self = .list(
        of: of, axis: container.token(.axis, WidgetAxis.column), space: space,
        limit: min(max(container.token(.limit, 1), 1), WidgetBounds.maxListLimit),
        cols: min(max(container.token(.cols, 1), 1), WidgetBounds.maxGridCols), even: container.token(.even, false),
        box: listBox, item: item, overflow: node(.overflow), empty: node(.empty))
    case "spacer": self = .spacer
    case "text":
      self = .text(text: container.optionalToken(.text), bind: container.optionalToken(.bind), style: WidgetTextStyle(container))
    case "icon":
      self = .icon(
        key: container.optionalToken(.key), bind: container.optionalToken(.bind), size: container.token(.size, WidgetSize.m),
        ink: container.token(.ink, WidgetInk.foreground))
    case "value":
      guard let bind: String = container.optionalToken(.bind) else {
        self = .unsupported(kind)
        return
      }
      self = .value(
        bind: bind, unit: container.optionalToken(.unit), size: container.token(.size, WidgetSize.m),
        weight: container.token(.weight, WidgetWeight.semibold), ink: container.token(.ink, WidgetInk.foreground))
    case "gauge":
      guard let bind: String = container.optionalToken(.bind) else {
        self = .unsupported(kind)
        return
      }
      self = .gauge(
        bind: bind, style: container.token(.style, WidgetGaugeStyle.ring), size: container.token(.size, WidgetSize.m),
        ink: container.token(.ink, WidgetInk.accent), center: node(.center), marker: container.token(.marker, false),
        scale: container.optionalToken(.scale))
    case "sparkline":
      guard let bind: String = container.optionalToken(.bind) else {
        self = .unsupported(kind)
        return
      }
      self = .sparkline(
        bind: bind, ink: container.token(.ink, WidgetInk.accent), size: container.token(.size, WidgetSize.m),
        style: container.token(.style, WidgetSparklineStyle.line))
    case "image":
      guard let bind: String = container.optionalToken(.bind) else {
        self = .unsupported(kind)
        return
      }
      self = .image(bind: bind)
    case "device-tile":
      guard let bind: String = container.optionalToken(.bind) else {
        self = .unsupported(kind)
        return
      }
      self = .deviceTile(bind: bind)
    case "button":
      guard let action: WidgetAction = container.optionalToken(.action), let child = node(.child) else {
        self = .unsupported(kind)
        return
      }
      let bind: String? = container.optionalToken(.bind)
      // A device action with nothing to act on never runs: the button is a notice, not an inert half-button.
      if action.needsBind && bind == nil {
        self = .unsupported(kind)
        return
      }
      self = .button(action: action, bind: action.needsBind ? bind : nil, child: child)
    case "controls":
      guard let bind: String = container.optionalToken(.bind) else {
        self = .unsupported(kind)
        return
      }
      self = .controls(bind: bind, size: container.token(.size, WidgetSize.s))
    case "divider": self = forContent ? .divider : .unsupported(kind)
    case "swatch":
      self = .swatch(ink: container.token(.ink, WidgetInk.data), size: container.token(.size, WidgetSize.m))
    case "timeline":
      guard let of: String = container.optionalToken(.of), let from: String = container.optionalToken(.from),
        let to: String = container.optionalToken(.to)
      else {
        self = .unsupported(kind)
        return
      }
      self = .timeline(
        of: of, ticks: container.optionalToken(.ticks), from: from, to: to, now: container.optionalToken(.now),
        size: container.token(.size, WidgetSize.xs))
    case "schedule":
      guard let of: String = container.optionalToken(.of) else {
        self = .unsupported(kind)
        return
      }
      self = .schedule(of: of, side: container.optionalToken(.side), empty: node(.empty), lines: container.optionalToken(.lines))
    case "spans":
      guard let cells: String = container.optionalToken(.cells), let of: String = container.optionalToken(.of), let item = node(.item) else {
        self = .unsupported(kind)
        return
      }
      self = .spans(cells: cells, of: of, item: item)
    default: self = .unsupported(kind)
    }
  }
}

extension WidgetNode {
  /// The node without its level meta.
  public var untagged: WidgetNode {
    if case .tagged(_, let inner) = self { return inner }
    return self
  }

  /// The level meta of the node; empty for a node that has none.
  public var meta: WidgetNodeMeta {
    if case .tagged(let meta, _) = self { return meta }
    return WidgetNodeMeta()
  }
}

// MARK: Bounds

extension WidgetNode {
  /// The tree cut to `WidgetBounds`: a node past the depth or the node budget is dropped (the root itself becomes the
  /// notice when it cannot be kept).
  public func bounded() -> WidgetNode {
    var report = WidgetBoundsReport()
    return bounded(report: &report)
  }

  /// `bounded()` that also says how many nodes it cut and why (a dropped subtree counts every node in it).
  public func bounded(report: inout WidgetBoundsReport) -> WidgetNode {
    var budget = WidgetBounds.maxNodes
    return clamp(depth: 1, budget: &budget, report: &report) ?? .unsupported("limit")
  }

  /// Counts `dropped` nodes against the bound that cut them: past the depth first, else the node budget.
  private static func record(_ dropped: Int, depth: Int, _ report: inout WidgetBoundsReport) {
    if depth > WidgetBounds.maxDepth { report.droppedForDepth += dropped } else { report.droppedForBudget += dropped }
  }

  private func clamp(depth: Int, budget: inout Int, report: inout WidgetBoundsReport) -> WidgetNode? {
    if case .tagged(let meta, let inner) = self {
      return inner.clamp(depth: depth, budget: &budget, report: &report).map { .tagged(meta, $0) }
    }
    guard depth <= WidgetBounds.maxDepth, budget > 0 else {
      Self.record(count, depth: depth, &report)
      return nil
    }
    budget -= 1
    func many(_ nodes: [WidgetNode], _ budget: inout Int, _ report: inout WidgetBoundsReport) -> [WidgetNode] {
      var kept: [WidgetNode] = []
      for (index, node) in nodes.enumerated() {
        guard let clamped = node.clamp(depth: depth + 1, budget: &budget, report: &report) else {
          // The first refusal already counted its own subtree; the siblings after it are cut for the same reason.
          for rest in nodes.dropFirst(index + 1) { Self.record(rest.count, depth: depth + 1, &report) }
          break
        }
        kept.append(clamped)
      }
      return kept
    }
    switch self {
    case .stack(let axis, let space, let align, let box, let children):
      return .stack(axis: axis, space: space, align: align, box: box, children: many(children, &budget, &report))
    case .grid(let cols, let space, let box, let children):
      return .grid(cols: cols, space: space, box: box, children: many(children, &budget, &report))
    case .list(let of, let axis, let space, let limit, let cols, let even, let box, let item, let overflow, let empty):
      guard let item = item.clamp(depth: depth + 1, budget: &budget, report: &report) else {
        // The template is gone, so the list, its overflow mark and its empty state go with it.
        Self.record(1 + (overflow?.count ?? 0) + (empty?.count ?? 0), depth: depth + 1, &report)
        return nil
      }
      return .list(
        of: of, axis: axis, space: space, limit: limit, cols: cols, even: even, box: box, item: item,
        overflow: overflow?.clamp(depth: depth + 1, budget: &budget, report: &report),
        empty: empty?.clamp(depth: depth + 1, budget: &budget, report: &report))
    case .gauge(let bind, let style, let size, let ink, let center, let marker, let scale):
      return .gauge(
        bind: bind, style: style, size: size, ink: ink, center: center?.clamp(depth: depth + 1, budget: &budget, report: &report),
        marker: marker, scale: scale)
    case .button(let action, let bind, let child):
      guard let child = child.clamp(depth: depth + 1, budget: &budget, report: &report) else {
        Self.record(1, depth: depth + 1, &report)
        return nil
      }
      return .button(action: action, bind: bind, child: child)
    case .schedule(let of, let side, let empty, let lines):
      return .schedule(of: of, side: side, empty: empty?.clamp(depth: depth + 1, budget: &budget, report: &report), lines: lines)
    case .spans(let cells, let of, let item):
      guard let item = item.clamp(depth: depth + 1, budget: &budget, report: &report) else {
        Self.record(1, depth: depth + 1, &report)
        return nil
      }
      return .spans(cells: cells, of: of, item: item)
    default: return self
    }
  }

  /// Every node of the tree, parent before children (the bounds and the specs count with it).
  public var count: Int {
    switch self {
    case .tagged(_, let inner): return inner.count
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return 1 + children.reduce(0) { $0 + $1.count }
    case .list(_, _, _, _, _, _, _, let item, let overflow, let empty):
      return 1 + item.count + (overflow?.count ?? 0) + (empty?.count ?? 0)
    case .gauge(_, _, _, _, let center, _, _): return 1 + (center?.count ?? 0)
    case .button(_, _, let child): return 1 + child.count
    case .schedule(_, _, let empty, _): return 1 + (empty?.count ?? 0)
    case .spans(_, _, let item): return 1 + item.count
    default: return 1
    }
  }
}

// MARK: Encoding

extension WidgetBox {
  func encode(to container: inout KeyedEncodingContainer<WidgetNode.Key>) throws {
    if pad != .none { try container.encode(pad, forKey: .pad) }
    try container.encodeIfPresent(fill, forKey: .fill)
    try container.encodeIfPresent(fillBind, forKey: .fillBind)
    if soft { try container.encode(soft, forKey: .soft) }
    try container.encodeIfPresent(outline, forKey: .outline)
    if shape != .rect { try container.encode(shape, forKey: .shape) }
    if grow { try container.encode(grow, forKey: .grow) }
    try container.encodeIfPresent(dimUnless, forKey: .dimUnless)
    if stretch { try container.encode(stretch, forKey: .stretch) }
    try container.encodeIfPresent(fillIf, forKey: .fillIf)
    try container.encodeIfPresent(showIf, forKey: .showIf)
    try container.encodeIfPresent(linkBind, forKey: .linkBind)
    if dimWhileBusy { try container.encode(dimWhileBusy, forKey: .dimWhileBusy) }
    if divided { try container.encode(divided, forKey: .divided) }
    if pagedKey != nil { try container.encode(true, forKey: .paged) }
  }
}

/// A tree written back is the tree that was read: the app stamps the hub's list with a slot and stores it for the widget.
extension WidgetNode: Encodable {
  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: Key.self)
    try encode(into: &container)
  }

  func encode(into container: inout KeyedEncodingContainer<Key>) throws {
    switch self {
    case .tagged(let meta, let inner):
      try inner.encode(into: &container)
      try meta.encode(to: &container)
    case .stack(let axis, let space, let align, let box, let children):
      try container.encode(axis.rawValue, forKey: .kind)
      try container.encode(space, forKey: .space)
      try container.encode(align, forKey: .align)
      try box.encode(to: &container)
      try container.encode(children, forKey: .children)
    case .grid(let cols, let space, let box, let children):
      try container.encode("grid", forKey: .kind)
      try container.encode(cols, forKey: .cols)
      try container.encode(space, forKey: .space)
      try box.encode(to: &container)
      try container.encode(children, forKey: .children)
    case .list(let of, let axis, let space, let limit, let cols, let even, let box, let item, let overflow, let empty):
      try container.encode("list", forKey: .kind)
      try container.encode(of, forKey: .of)
      try container.encode(axis, forKey: .axis)
      try container.encode(space, forKey: .space)
      try container.encode(limit, forKey: .limit)
      if cols > 1 { try container.encode(cols, forKey: .cols) }
      if even { try container.encode(even, forKey: .even) }
      try box.encode(to: &container)
      try container.encode(item, forKey: .item)
      try container.encodeIfPresent(overflow, forKey: .overflow)
      try container.encodeIfPresent(empty, forKey: .empty)
    case .spacer: try container.encode("spacer", forKey: .kind)
    case .divider: try container.encode("divider", forKey: .kind)
    case .text(let text, let bind, let style):
      try container.encode("text", forKey: .kind)
      try container.encodeIfPresent(text, forKey: .text)
      try container.encodeIfPresent(bind, forKey: .bind)
      try container.encode(style.size, forKey: .size)
      try container.encode(style.weight, forKey: .weight)
      try container.encode(style.ink, forKey: .ink)
      try container.encodeIfPresent(style.inkBind, forKey: .inkBind)
      try container.encode(style.lines, forKey: .lines)
      try container.encode(style.shrink, forKey: .shrink)
      if style.grow { try container.encode(style.grow, forKey: .grow) }
      if style.align != .start { try container.encode(style.align, forKey: .align) }
      if style.width > 0 { try container.encode(style.width, forKey: .width) }
    case .icon(let key, let bind, let size, let ink):
      try container.encode("icon", forKey: .kind)
      try container.encodeIfPresent(key, forKey: .key)
      try container.encodeIfPresent(bind, forKey: .bind)
      try container.encode(size, forKey: .size)
      try container.encode(ink, forKey: .ink)
    case .value(let bind, let unit, let size, let weight, let ink):
      try container.encode("value", forKey: .kind)
      try container.encode(bind, forKey: .bind)
      try container.encodeIfPresent(unit, forKey: .unit)
      try container.encode(size, forKey: .size)
      try container.encode(weight, forKey: .weight)
      try container.encode(ink, forKey: .ink)
    case .gauge(let bind, let style, let size, let ink, let center, let marker, let scale):
      try container.encode("gauge", forKey: .kind)
      try container.encode(bind, forKey: .bind)
      try container.encode(style, forKey: .style)
      try container.encode(size, forKey: .size)
      try container.encode(ink, forKey: .ink)
      try container.encodeIfPresent(center, forKey: .center)
      if marker { try container.encode(marker, forKey: .marker) }
      try container.encodeIfPresent(scale, forKey: .scale)
    case .sparkline(let bind, let ink, let size, let style):
      try container.encode("sparkline", forKey: .kind)
      try container.encode(bind, forKey: .bind)
      try container.encode(ink, forKey: .ink)
      try container.encode(size, forKey: .size)
      if style != .line { try container.encode(style, forKey: .style) }
    case .image(let bind):
      try container.encode("image", forKey: .kind)
      try container.encode(bind, forKey: .bind)
    case .deviceTile(let bind):
      try container.encode("device-tile", forKey: .kind)
      try container.encode(bind, forKey: .bind)
    case .button(let action, let bind, let child):
      try container.encode("button", forKey: .kind)
      try container.encode(action, forKey: .action)
      try container.encodeIfPresent(bind, forKey: .bind)
      try container.encode(child, forKey: .child)
    case .controls(let bind, let size):
      try container.encode("controls", forKey: .kind)
      try container.encode(bind, forKey: .bind)
      try container.encode(size, forKey: .size)
    case .swatch(let ink, let size):
      try container.encode("swatch", forKey: .kind)
      try container.encode(ink, forKey: .ink)
      try container.encode(size, forKey: .size)
    case .timeline(let of, let ticks, let from, let to, let now, let size):
      try container.encode("timeline", forKey: .kind)
      try container.encode(of, forKey: .of)
      try container.encodeIfPresent(ticks, forKey: .ticks)
      try container.encode(from, forKey: .from)
      try container.encode(to, forKey: .to)
      try container.encodeIfPresent(now, forKey: .now)
      try container.encode(size, forKey: .size)
    case .schedule(let of, let side, let empty, let lines):
      try container.encode("schedule", forKey: .kind)
      try container.encode(of, forKey: .of)
      try container.encodeIfPresent(side, forKey: .side)
      try container.encodeIfPresent(empty, forKey: .empty)
      try container.encodeIfPresent(lines, forKey: .lines)
    case .spans(let cells, let of, let item):
      try container.encode("spans", forKey: .kind)
      try container.encode(cells, forKey: .cells)
      try container.encode(of, forKey: .of)
      try container.encode(item, forKey: .item)
    case .unsupported(let kind): try container.encode(kind, forKey: .kind)
    }
  }
}
