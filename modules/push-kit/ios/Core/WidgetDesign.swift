import Foundation
import os

// The widget design, v2 (planning#1399): what the operator composes (or a preset provides) and the hub keeps in the
// account settings (`viewer.widgets`). A design is DATA SOURCES plus one TREE of primitives per size class (see
// `WidgetTree.swift`); there are no templates. v2 REPLACES v1: the hub converted every stored v1 design once, and this
// build decodes `version: 2` only (any other version fails the design's decode and the list drops it). Everything a
// design says is a token or a key: no colour value, no point size.

/// The size classes a design has a tree for. `small` / `medium` / `large` are the iPhone home screen, `s` / `m` / `l`
/// the generic classes the web dashboard uses (`s` = `small`...), `accessory*` the lock screen and the watch. `row` is the
/// one-device level a grid cell or a list line draws (planning#1417): it has a tree of its own and no twin.
public enum WidgetSizeClass: String, Codable, Hashable, Sendable, CaseIterable {
  case s, m, l, row
  case small, medium, large
  case accessoryCircular, accessoryRectangular, accessoryInline, accessoryCorner

  /// The trees to try for this class, in order: its own, then its generic twin.
  public var lookup: [WidgetSizeClass] {
    switch self {
    case .small: return [.small, .s]
    case .medium: return [.medium, .m]
    case .large: return [.large, .l]
    case .s: return [.s, .small]
    case .m: return [.m, .medium]
    case .l: return [.l, .large]
    // The corner is a watch-only family: it reads the circular tree when it has no tree of its own.
    case .accessoryCorner: return [.accessoryCorner, .accessoryCircular]
    default: return [self]
    }
  }
}

/// Where a source reads from. A word this build does not know is `unsupported`: its binds draw the dash.
public enum WidgetSourceKind: Equatable, Hashable, Sendable, Codable {
  case device, nodeMetric, pipeline, camera, deviceTiles, running, calendar
  /// One of the hub's summaries (planning#1667), named by the source's `view`. It has no tree: `SystemFaces` draws it.
  case system
  case unsupported(String)

  public init(from decoder: Decoder) throws {
    let word = try decoder.singleValueContainer().decode(String.self)
    switch word {
    case "device": self = .device
    case "node-metric": self = .nodeMetric
    case "pipeline": self = .pipeline
    case "camera": self = .camera
    case "device-tiles": self = .deviceTiles
    case "running": self = .running
    case "calendar": self = .calendar
    case "system": self = .system
    default: self = .unsupported(word)
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    switch self {
    case .device: try container.encode("device")
    case .nodeMetric: try container.encode("node-metric")
    case .pipeline: try container.encode("pipeline")
    case .camera: try container.encode("camera")
    case .deviceTiles: try container.encode("device-tiles")
    case .running: try container.encode("running")
    case .calendar: try container.encode("calendar")
    case .system: try container.encode("system")
    case .unsupported(let word): try container.encode(word)
    }
  }

  /// The kinds the `readValues` batch answers (one `WidgetValue` per item).
  public var readsValue: Bool {
    switch self {
    case .device, .nodeMetric, .pipeline: return true
    default: return false
    }
  }
}

/// The calendar source's options. Every field has a default; an unknown word falls to it.
public struct WidgetCalendarOptions: Codable, Equatable, Hashable, Sendable {
  public enum Palette: String, Codable, Hashable, Sendable {
    /// Each event in its calendar's own colour (data from the hub or the phone).
    case calendar
    /// One ink for every event: the design's `accent`.
    case mono
  }

  public let view: CalendarViewKind
  public let firstWeekday: CalendarFirstWeekday
  /// A leading ISO 8601 week-number column in the month grid. On unless the design says otherwise.
  public let weekNumbers: Bool
  public let palette: Palette
  /// The calendars picked in each source; absent or empty = none of that source (nothing picked anywhere draws nothing
  /// and asks to choose calendars).
  public let hub: [String]?
  public let phone: [String]?
  /// The colour role the today marker, the chevrons and the month title take. `primary` is the look the widget always had.
  public let accent: CalendarTint
  /// The role whose fill tints the whole widget (the text on it takes the role's `on` ink); nil is the system background.
  public let background: CalendarTint?

  public init(
    view: CalendarViewKind = .agenda, firstWeekday: CalendarFirstWeekday = .auto, weekNumbers: Bool = true,
    palette: Palette = .calendar, hub: [String]? = nil, phone: [String]? = nil,
    accent: CalendarTint = .primary, background: CalendarTint? = nil
  ) {
    self.view = view
    self.firstWeekday = firstWeekday
    self.weekNumbers = weekNumbers
    self.palette = palette
    self.hub = hub
    self.phone = phone
    self.accent = accent
    self.background = background
  }

  private enum Key: String, CodingKey { case view, firstWeekday, weekNumbers, palette, hub, phone, accent, background }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    view = container.token(.view, CalendarViewKind.agenda)
    firstWeekday = container.token(.firstWeekday, CalendarFirstWeekday.auto)
    weekNumbers = container.token(.weekNumbers, true)
    palette = container.token(.palette, Palette.calendar)
    hub = container.optionalToken(.hub)
    phone = container.optionalToken(.phone)
    accent = container.token(.accent, CalendarTint.primary)
    background = container.optionalToken(.background)
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: Key.self)
    try container.encode(view, forKey: .view)
    try container.encode(firstWeekday, forKey: .firstWeekday)
    try container.encode(weekNumbers, forKey: .weekNumbers)
    try container.encode(palette, forKey: .palette)
    try container.encodeIfPresent(hub, forKey: .hub)
    try container.encodeIfPresent(phone, forKey: .phone)
    try container.encode(accent, forKey: .accent)
    try container.encodeIfPresent(background, forKey: .background)
  }
}

/// A widget colour the operator picks: a role of the generated palette, never a value. Its ink is the role's own word,
/// its fill and the ink on that fill come from the role's fill pair.
public enum CalendarTint: String, Codable, Hashable, Sendable, CaseIterable {
  case primary, success, info, danger, warning

  public var role: PaletteRole {
    switch self {
    case .primary: return .primary
    case .success: return .success
    case .info: return .info
    case .danger: return .danger
    case .warning: return .warning
    }
  }

  public var ink: WidgetInk {
    switch self {
    case .primary: return .primary
    case .success: return .success
    case .info: return .info
    case .danger: return .danger
    case .warning: return .warning
    }
  }
}

extension WidgetSizeClass {
  /// The lock screen and the watch: no container background, so a tinted background never reaches them.
  /// A face with no room for rows: a circle or a corner.
  public var isRound: Bool { self == .accessoryCircular || self == .accessoryCorner }

  public var isAccessory: Bool {
    switch self {
    case .accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner: return true
    default: return false
    }
  }
}

/// The window a trend is measured over; the hub answers `trend` for the window the source asks.
public enum WidgetTrendWindow: String, Codable, Hashable, Sendable {
  case m15 = "15m"
  case h1 = "1h"
  case h3 = "3h"
  case h24 = "24h"
}

/// Where a design is shown, chosen when it is made: the Home Screen, the Lock Screen or a watch face. A design carries every
/// family of its place; there is no migration, so a design that names none (or one this build does not know) is not read.
public enum WidgetPlace: String, Codable, Hashable, Sendable {
  case home, lock, watch
}

/// A data source of a design, addressed by its `key` from the tree's binds.
public struct WidgetSource: Codable, Equatable, Hashable, Sendable {
  public let key: String
  public let kind: WidgetSourceKind
  /// The device of a `device` / `camera` source; 0 when the kind has none.
  public let deviceId: Int
  /// The devices of a `device-tiles` / `running` source (`running`: absent = every running device).
  public let deviceIds: [Int]?
  public let cap: String?
  public let path: String?
  /// The caption of this source (a row's name).
  public let label: String?
  /// `node-metric`: one node (absent = the cluster); `metric`: the metric word of `node-metric` and `pipeline`.
  public let nodeId: String?
  public let metric: String?
  /// How many items a collection source reads at most.
  public let limit: Int?
  /// The unit and precision this source's numbers are drawn with (the default is what the hub reports).
  public let format: WidgetFormat
  /// The bounds of the fraction a gauge draws.
  public let range: WidgetRange?
  public let calendar: WidgetCalendarOptions?
  /// The window a trend is measured over (the hub answers `trend` for it); absent asks for none.
  public let trendWindow: WidgetTrendWindow?
  /// Which summary a `system` source shows (`SystemView`), as written: a word this build does not know is kept.
  public let view: String?

  public init(
    key: String = "main", kind: WidgetSourceKind = .device, deviceId: Int = 0, deviceIds: [Int]? = nil, cap: String? = nil,
    path: String? = nil, label: String? = nil, nodeId: String? = nil, metric: String? = nil, limit: Int? = nil,
    format: WidgetFormat = WidgetFormat(), range: WidgetRange? = nil, calendar: WidgetCalendarOptions? = nil,
    trendWindow: WidgetTrendWindow? = nil, view: String? = nil
  ) {
    self.trendWindow = trendWindow
    self.view = view
    self.key = key
    self.kind = kind
    self.deviceId = deviceId
    self.deviceIds = deviceIds
    self.cap = cap
    self.path = path
    self.label = label
    self.nodeId = nodeId
    self.metric = metric
    self.limit = limit
    self.format = format
    self.range = range
    self.calendar = calendar
  }

  private enum Key: String, CodingKey {
    case key, kind, deviceId, deviceIds, cap, path, label, nodeId, metric, limit, format, range, calendar, trendWindow, view
  }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    key = try container.decode(String.self, forKey: .key)
    kind = try container.decode(WidgetSourceKind.self, forKey: .kind)
    deviceId = try container.decodeIfPresent(Int.self, forKey: .deviceId) ?? 0
    deviceIds = container.optionalToken(.deviceIds)
    cap = try container.decodeIfPresent(String.self, forKey: .cap)
    path = try container.decodeIfPresent(String.self, forKey: .path)
    label = try container.decodeIfPresent(String.self, forKey: .label)
    nodeId = try container.decodeIfPresent(String.self, forKey: .nodeId)
    metric = try container.decodeIfPresent(String.self, forKey: .metric)
    limit = container.optionalToken(.limit)
    format = container.token(.format, WidgetFormat())
    range = container.optionalToken(.range)
    calendar = container.optionalToken(.calendar)
    trendWindow = container.optionalToken(.trendWindow)
    view = container.optionalToken(.view)
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: Key.self)
    try container.encode(key, forKey: .key)
    try container.encodeIfPresent(trendWindow, forKey: .trendWindow)
    try container.encodeIfPresent(view, forKey: .view)
    try container.encode(kind, forKey: .kind)
    if deviceId > 0 { try container.encode(deviceId, forKey: .deviceId) }
    try container.encodeIfPresent(deviceIds, forKey: .deviceIds)
    try container.encodeIfPresent(cap, forKey: .cap)
    try container.encodeIfPresent(path, forKey: .path)
    try container.encodeIfPresent(label, forKey: .label)
    try container.encodeIfPresent(nodeId, forKey: .nodeId)
    try container.encodeIfPresent(metric, forKey: .metric)
    try container.encodeIfPresent(limit, forKey: .limit)
    try container.encode(format, forKey: .format)
    try container.encodeIfPresent(range, forKey: .range)
    try container.encodeIfPresent(calendar, forKey: .calendar)
  }
}

/// How the design is coloured: a palette entry (`colorRole`) and/or a device category (`TileKind` vocabulary), plus the
/// catalog icon key. Nothing here is a colour value; the renderer takes colours from the app palette only, so an entry
/// the app palette has no role for falls to the category's role, then to the accent.
public struct WidgetStyle: Codable, Equatable, Hashable, Sendable {
  public let category: String?
  public let colorRole: String?
  public let icon: String?

  public init(category: String? = nil, colorRole: String? = nil, icon: String? = nil) {
    self.category = category
    self.colorRole = colorRole
    self.icon = icon
  }

  /// The category an entry id stands for when it is also a category word ("lock", "sensor", "cover", "switch").
  private var entryCategory: ControlCategory? {
    guard let colorRole else { return nil }
    let category = ControlCategory.of(colorRole)
    return category == .other ? nil : category
  }

  /// A palette role named outright wins; then an entry that is a category word; then the category; then the accent.
  public func paletteRole(state: String?) -> PaletteRole {
    if let colorRole, let named = PaletteRole.named(colorRole) { return named }
    if let entry = entryCategory { return entry.role(state: state) }
    if let category {
      let known = ControlCategory.of(category)
      // The editor stores its yellow choice as this category: a colour a person picked, not a device that is on.
      return known == .light ? .warning : known.role(state: state)
    }
    return .primary
  }

  /// Whether the tile is drawn lit (category colour over the surface) for this state.
  public func isLit(state: String?) -> Bool {
    if let category { return ControlCategory.of(category).isLit(state: state) }
    if let entry = entryCategory { return entry.isLit(state: state) }
    return colorRole != nil
  }
}

extension PaletteRole {
  public static func named(_ name: String) -> PaletteRole? {
    switch name {
    case "warning": return .warning
    case "success": return .success
    case "danger": return .danger
    case "info": return .info
    case "primary": return .primary
    case "heat": return .heat
    case "live": return .live
    case "favourite": return .favourite
    default: return nil
    }
  }

  /// The ink token of this role.
  public var ink: WidgetInk {
    switch self {
    case .warning: return .warning
    case .success: return .success
    case .danger: return .danger
    case .info: return .info
    case .primary: return .primary
    case .heat: return .heat
    case .live: return .live
    case .favourite: return .favourite
    }
  }
}

public struct WidgetFormat: Codable, Equatable, Hashable, Sendable {
  public let unit: String?
  public let precision: Int?

  public init(unit: String? = nil, precision: Int? = nil) {
    self.unit = unit
    self.precision = precision
  }
}

/// One end of a gauge: a number, or the number of another source (a tank's capacity, a thermostat's setpoint range).
/// `{kind:'fixed', value}` | `{kind:'source', key}` | `{kind:'today', of}`: the lowest or highest the value itself had today.
public enum WidgetRangeEnd: Equatable, Hashable, Sendable, Codable {
  case fixed(Double)
  case source(String)
  case today(WidgetDayExtreme)

  private enum Key: String, CodingKey { case kind, value, key, of }

  /// Whether the hub must be asked for the day's extremes of the value.
  var readsToday: Bool {
    if case .today = self { return true }
    return false
  }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    switch try container.decode(String.self, forKey: .kind) {
    case "fixed": self = .fixed(try container.decode(Double.self, forKey: .value))
    case "source": self = .source(try container.decode(String.self, forKey: .key))
    case "today": self = .today(try container.decode(WidgetDayExtreme.self, forKey: .of))
    case let other:
      throw DecodingError.dataCorruptedError(forKey: .kind, in: container, debugDescription: "unknown range kind \(other)")
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: Key.self)
    switch self {
    case .fixed(let value):
      try container.encode("fixed", forKey: .kind)
      try container.encode(value, forKey: .value)
    case .source(let key):
      try container.encode("source", forKey: .kind)
      try container.encode(key, forKey: .key)
    case .today(let extreme):
      try container.encode("today", forKey: .kind)
      try container.encode(extreme, forKey: .of)
    }
  }
}

public enum WidgetDayExtreme: String, Codable, Hashable, Sendable { case min, max }

/// A gauge's bounds. An end that is absent, or whose kind this app does not know, reads as missing: the gauge then
/// draws the value without an arc.
public struct WidgetRange: Codable, Equatable, Hashable, Sendable {
  public let min: WidgetRangeEnd?
  public let max: WidgetRangeEnd?
  /// The thresholds a `zones` gauge splits the range at, in the order they were written: each is a fixed number or the number
  /// of another source, like the ends. A list with one end this build cannot read is absent (a shifted split would lie).
  public let zones: [WidgetRangeEnd]?

  public init(min: WidgetRangeEnd? = nil, max: WidgetRangeEnd? = nil, zones: [WidgetRangeEnd]? = nil) {
    self.min = min
    self.max = max
    self.zones = zones
  }

  private enum Key: String, CodingKey { case min, max, zones }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    min = container.optionalToken(.min)
    max = container.optionalToken(.max)
    zones = container.optionalToken(.zones)
  }
}

public enum WidgetTap: Equatable, Sendable, Codable {
  case openDevice, openCameraLive, openApp, primaryAction

  public init(from decoder: Decoder) throws {
    switch try decoder.singleValueContainer().decode(String.self) {
    case "open-device": self = .openDevice
    case "open-camera-live": self = .openCameraLive
    case "primary-action": self = .primaryAction
    // An unknown tap opens the app: it never runs anything.
    default: self = .openApp
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    switch self {
    case .openDevice: try container.encode("open-device")
    case .openCameraLive: try container.encode("open-camera-live")
    case .openApp: try container.encode("open-app")
    case .primaryAction: try container.encode("primary-action")
    }
  }
}

public struct WidgetDesign: Equatable, Sendable, Identifiable {
  /// The one design version this build reads.
  public static let supportedVersion = 2
  /// What this build can DRAW (planning#1417): a design that names a higher `minRenderer` needs a node or a bind this build
  /// does not know, so it is kept as a notice instead of being drawn wrong. Version 2 is the level vocabulary (`row`,
  /// `priority` / `keep` / `slot`, `valueBind` / `selectedBind`, the `tile.*` binds).
  public static let rendererVersion = 2

  public let version: Int
  public let id: String
  public let name: String
  /// The size classes the design offers; each has a tree in `sizes`.
  public let families: [WidgetSizeClass]
  public let sources: [WidgetSource]
  public let style: WidgetStyle
  public let sizes: [WidgetSizeClass: WidgetNode]
  public let tap: WidgetTap
  /// Where the design is shown. A document without one is a Home design (the hub's schema defaults it); an unknown value is refused (`WidgetDesignRefusal.unknownPlace`).
  public let place: WidgetPlace

  /// A design the app shows on the phone (the Home Screen and the Lock Screen); the watch has its own list.
  public var isOnPhone: Bool { place != .watch }

  public init(
    id: String, name: String, families: [WidgetSizeClass], sources: [WidgetSource], sizes: [WidgetSizeClass: WidgetNode],
    place: WidgetPlace = .home, style: WidgetStyle = WidgetStyle(), tap: WidgetTap = .openApp, log: PushKitLog? = nil
  ) {
    self.place = place
    self.version = Self.supportedVersion
    self.id = id
    self.name = name
    self.families = families
    self.sources = sources
    self.style = style
    self.sizes = Self.bound(sizes, refused: [:], designId: id, log: log)
    self.tap = tap
  }

  /// The trees cut to the bounds. A size class that lost nodes writes ONE warning (design id, size class, counts, never a
  /// name): a cut that nobody sees reads as a widget that is simply wrong. `refused` is what the decoder cut on the way in.
  static func bound(
    _ trees: [WidgetSizeClass: WidgetNode], refused: [WidgetSizeClass: Int], designId: String, log: PushKitLog?
  ) -> [WidgetSizeClass: WidgetNode] {
    let log = log ?? PushKitLog(subsystem: "push-kit", category: "widget-design", source: "nce")
    var kept: [WidgetSizeClass: WidgetNode] = [:]
    for (size, tree) in trees {
      var report = WidgetBoundsReport()
      kept[size] = tree.bounded(report: &report)
      let refusedHere = refused[size] ?? 0
      guard !report.isEmpty || refusedHere > 0 else { continue }
      // Stores re-decode a design on every read: one line per design and size class for the life of the process.
      guard WidgetLogOnce.first("cut|\(designId)|\(size.rawValue)") else { continue }
      log.warning(
        "widget design tree cut to the bounds",
        [
          "design": designId, "size": size.rawValue, "droppedForDepth": report.droppedForDepth,
          "droppedForBudget": report.droppedForBudget, "refused": refusedHere,
        ])
    }
    return kept
  }

  /// The tree this size class draws: its own, then its generic twin. nil draws the notice.
  public func tree(for size: WidgetSizeClass) -> WidgetNode? {
    size.lookup.lazy.compactMap { sizes[$0] }.first
  }

  /// The device the tap acts on: the first source that names one.
  public var primaryDeviceId: Int? { sources.first { $0.deviceId > 0 }?.deviceId ?? sources.first?.deviceIds?.first }

  public func source(_ key: String) -> WidgetSource? { sources.first { $0.key == key } }
}

extension WidgetDesign: Codable {
  private enum Key: String, CodingKey { case version, id, name, families, sources, style, sizes, tap, place, minRenderer }

  /// One entry that cannot be read is dropped, never the whole design.
  private struct Lenient<T: Decodable>: Decodable {
    let value: T?
    init(from decoder: Decoder) throws { value = try? T(from: decoder) }
  }

  /// A size class's tree, read on a fresh budget of nodes and depth.
  private struct LenientTree: Decodable {
    let value: WidgetNode?
    /// Nodes the decoder refused while reading this tree (past the depth or the node budget).
    let refused: Int
    init(from decoder: Decoder) throws {
      let state = decoder.userInfo[.widgetGuard] as? WidgetDecodeGuard
      state?.reset()
      let before = state?.refused ?? 0
      value = try? WidgetNode(from: decoder)
      refused = (state?.refused ?? 0) - before
    }
  }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    let version = try container.decode(Int.self, forKey: .version)
    guard version == Self.supportedVersion else {
      throw DecodingError.dataCorruptedError(
        forKey: .version, in: container, debugDescription: "unsupported design version \(version)")
    }
    if let needed = try? container.decodeIfPresent(Int.self, forKey: .minRenderer), needed > Self.rendererVersion {
      throw WidgetDesignRefusal.newerRenderer(needed)
    }
    self.version = version
    if let placed: WidgetPlace = container.optionalToken(.place) {
      place = placed
    } else if let raw = try? container.decodeIfPresent(String.self, forKey: .place) {
      throw WidgetDesignRefusal.unknownPlace(raw)
    } else {
      place = .home
    }
    id = try container.decode(String.self, forKey: .id)
    name = try container.decode(String.self, forKey: .name)
    families = (try container.decode([Lenient<WidgetSizeClass>].self, forKey: .families)).compactMap(\.value)
    sources = (try container.decode([Lenient<WidgetSource>].self, forKey: .sources)).compactMap(\.value)
    style = container.token(.style, WidgetStyle())
    let trees = try container.decode([String: LenientTree].self, forKey: .sizes)
    var read: [WidgetSizeClass: WidgetNode] = [:]
    var refused: [WidgetSizeClass: Int] = [:]
    for (word, entry) in trees {
      guard let size = WidgetSizeClass(rawValue: word), let node = entry.value else { continue }
      read[size] = node
      refused[size] = entry.refused
    }
    sizes = Self.bound(read, refused: refused, designId: id, log: decoder.userInfo[.widgetLog] as? PushKitLog)
    tap = container.token(.tap, WidgetTap.openApp)
  }

  /// Written back whole (the app stamps a slot on the hub's list and stores it for the widget): trees included.
  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: Key.self)
    try container.encode(version, forKey: .version)
    try container.encode(place, forKey: .place)
    try container.encode(id, forKey: .id)
    try container.encode(name, forKey: .name)
    try container.encode(families, forKey: .families)
    try container.encode(sources, forKey: .sources)
    try container.encode(style, forKey: .style)
    try container.encode(Dictionary(uniqueKeysWithValues: sizes.map { ($0.key.rawValue, $0.value) }), forKey: .sizes)
    try container.encode(tap, forKey: .tap)
  }
}

/// Why a design is not drawn: the list keeps it only as a notice entry, with this reason in the log.
enum WidgetDesignRefusal: Error, Equatable {
  /// The place is a token this build does not know (a newer app wrote it).
  case unknownPlace(String)
  /// The design needs a newer renderer than this build (`WidgetDesign.rendererVersion`).
  case newerRenderer(Int)

  /// What the log says.
  var reason: String {
    switch self {
    case .unknownPlace(let raw): return "unknown place \(raw)"
    case .newerRenderer(let needed): return "needs renderer \(needed)"
    }
  }
}

/// The designs the operator made, as the hub keeps them (`viewer.widgets`, `WidgetDesignList`): the list a widget picks
/// from. `slot` is the only addition, stamped by the app when it writes the file.
public struct WidgetDesignList: Codable, Equatable, Sendable {
  public let designs: [WidgetDesign]
  /// The push slot of the hub these designs belong to (`PushSlot.id`): the widget reads values with that hub's
  /// credential. Absent: the first usable slot.
  public let slot: String?

  public init(designs: [WidgetDesign], slot: String? = nil) {
    self.designs = designs
    self.slot = slot
  }

  private enum Key: String, CodingKey { case designs, slot }

  /// One element that cannot be read never takes the list down: it becomes a design with no tree (the widget draws the
  /// notice, the app writes it back as it is) and is logged; an element with no id at all is dropped.
  private struct Element: Decodable {
    let design: WidgetDesign?
    private struct Head: Decodable {
      let id: String
      let name: String?
    }

    init(from decoder: Decoder) throws {
      design = Self.read(decoder)
    }

    private static func read(_ decoder: Decoder) -> WidgetDesign? {
      var reason = "unreadable"
      do {
        return try WidgetDesign(from: decoder)
      } catch let refusal as WidgetDesignRefusal {
        // No migration: the design is not drawn, but it stays in the list as a notice so the picker shows it as unusable.
        reason = refusal.reason
      } catch {}
      guard let head = try? Head(from: decoder) else {
        log.warning("widget design dropped: no id")
        return nil
      }
      log.warning("widget design refused, kept as a notice: id=\(head.id, privacy: .public) reason=\(reason, privacy: .public)")
      return WidgetDesign(id: head.id, name: head.name ?? head.id, families: [.small, .medium, .large], sources: [], sizes: [:])
    }

    private static let log = Logger(subsystem: "push-kit", category: "widget-design")
  }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    designs = try container.decode([Element].self, forKey: .designs).compactMap(\.design)
    slot = try container.decodeIfPresent(String.self, forKey: .slot)
  }

  public static func decode(_ data: Data) -> WidgetDesignList? {
    try? JSONDecoder.widget().decode(WidgetDesignList.self, from: data)
  }

  /// The list is the hub's document: the app stamps the slot on it and the widget reads it back.
  public func encode() -> Data? { try? JSONEncoder().encode(self) }
}
