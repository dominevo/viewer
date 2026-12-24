import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// Reading a saved grid for the widget (planning#1431): the hub's answer, the per-hub cache of the last good one, and what the
// widget says when there is nothing to draw.

/// The layout a widget was configured with. Its id is `<slot>:<gridId>` (like `DevicePick`): it names the server it was picked on,
/// so a widget moved to another server never draws, or asks for, a grid of the first. nil for the Automatic choice.
public struct GridLayoutPick: Equatable, Hashable, Sendable {
  public let slot: String
  public let gridId: String

  public init(slot: String, gridId: String) {
    self.slot = slot
    self.gridId = gridId
  }

  public var id: String { "\(slot):\(gridId)" }

  /// The grid id is the part after the LAST colon; a string that is not `<slot>:<gridId>` is nil.
  public init?(id: String) {
    guard let colon = id.lastIndex(of: ":"), colon != id.startIndex, id.index(after: colon) != id.endIndex else { return nil }
    self.init(slot: String(id[id.startIndex..<colon]), gridId: String(id[id.index(after: colon)...]))
  }

  /// The id of the Automatic entry: the widget's own devices and density, as before layouts existed.
  public static let automaticId = "automatic"
}

/// The saved grids of one hub in the App Group container: what the last read of each said, so a failed read keeps the last good one.
public struct GridLayoutCache {
  public static let fileName = SlotCacheFiles.gridLayouts
  public static let retention: TimeInterval = 30 * 24 * 3600
  private let file: SlotSectionFile

  public init(directory: URL) { file = SlotSectionFile(directory: directory, fileName: Self.fileName) }

  public static func appGroup(bundle: Bundle = .main) -> GridLayoutCache? {
    guard let group = bundle.object(forInfoDictionaryKey: PushKitConfig.Key.appGroup) as? String, !group.isEmpty,
      let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    return GridLayoutCache(directory: directory)
  }

  /// Every grid the slot holds that still decodes, by id.
  public func load(slot: String) -> [String: SavedGrid] {
    (file.read()[slot] ?? [:]).compactMapValues { GridLayoutWire.decode($0)?.layout }
  }

  public func save(
    slot: String, layouts: [SavedGrid], removed: Set<String> = [], readAt: Date? = nil, now: Date = Date(), log: PushKitLog? = nil
  ) {
    file.save(
      slot: slot, entries: Dictionary(layouts.map { ($0.id, $0.raw) }, uniquingKeysWith: { _, last in last }), removed: removed,
      readAt: readAt, now: now, retention: Self.retention, what: "grid layouts", count: "layouts", log: log)
  }
}

/// What reading one saved grid came to.
public enum GridLayoutOutcome {
  /// The grid; `live` is false when the hub could not be asked and this is the last good copy.
  case found(SavedGrid, live: Bool)
  /// The hub says it was deleted or is not the caller's.
  case deleted
  /// The hub could not be asked and nothing is cached.
  case unreadable
}

public enum GridLayoutRead {
  /// One grid. ONLY the hub's `{preset: null}` is `deleted` (and drops the cached copy); an unanswered call, a refused status or a
  /// record the build cannot use keeps the cached copy, or is `unreadable` with none. The reason is logged, counts only.
  public static func read(
    credentials: ApiCredentials?, id: String, slot: String, cache: GridLayoutCache?, http: HTTPSending = URLSessionHTTP(),
    log: PushKitLog? = nil
  ) async -> GridLayoutOutcome {
    let readAt = Date()
    let held = cache?.load(slot: slot)[id]
    let fallback: GridLayoutOutcome = held.map { .found($0, live: false) } ?? .unreadable
    guard let credentials, !credentials.isExpired(at: Date()) else { return fallback }
    guard let request = GridLayoutWire.getRequest(hub: credentials.endpoint, token: credentials.token, id: id) else { return fallback }
    guard let response = try? await http.exchange(request) else {
      log?.warning("grid layout unanswered", ["reason": "transport", "cached": held != nil])
      return fallback
    }
    switch GridLayoutWire.decodeGet(status: response.status, data: response.body) {
    case .found(let decoded)?:
      if decoded.dropped > 0 { log?.warning("grid layout cells dropped", ["dropped": decoded.dropped, "kept": decoded.layout.cells.count]) }
      cache?.save(slot: slot, layouts: [decoded.layout], readAt: readAt, log: log)
      return .found(decoded.layout, live: true)
    case .deleted?:
      cache?.save(slot: slot, layouts: [], removed: [id], readAt: readAt, log: log)
      return .deleted
    case nil:
      let reason = (200..<300).contains(response.status) ? "undecodable" : "status-\(response.status)"
      log?.warning("grid layout unanswered", ["reason": reason, "cached": held != nil])
      return fallback
    }
  }

  /// The grids a configuration names, by id (planning#1443). The system asks before every timeline of a configured widget,
  /// so the cache answers when it holds every one of them, whatever its age (the widget's own read of its grid keeps that
  /// copy current); the hub's list is read only for an id the cache does not hold.
  /// That one read is bounded (`HubLookup.bounded`) and its outcome is remembered by the process (`gate`): a grid the hub
  /// does not list is not asked again for `missWindow`, an unanswered read for `retryWindow`. A grid nothing names is
  /// absent: the caller keeps its id.
  public static func lookup(
    ids: [String], credentials: ApiCredentials?, slot: String, cache: GridLayoutCache?, http: HTTPSending = URLSessionHTTP(),
    log: PushKitLog? = nil, gate: HubLookupGate? = nil, now: Date = Date(), bound: TimeInterval = HubLookup.bound
  ) async -> [String: SavedGrid] {
    let held = cache?.load(slot: slot) ?? [:]
    let key = { (id: String) in "grid:\(slot):\(id)" }
    let pending = ids.filter { held[$0] == nil && !(gate?.holds(key($0), now: now) ?? false) }
    guard !pending.isEmpty else { return held }
    let answer = await HubLookup.bounded(bound) {
      await listed(credentials: credentials, slot: slot, cache: cache, http: http, log: log, timeout: bound, now: now)
    }
    guard let layouts = answer ?? nil else {
      for id in pending { gate?.hold(key(id), until: now.addingTimeInterval(HubLookup.retryWindow)) }
      return held
    }
    let byId = Dictionary(layouts.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    for id in pending where byId[id] == nil { gate?.hold(key(id), until: now.addingTimeInterval(HubLookup.missWindow)) }
    return held.merging(byId) { _, fresh in fresh }
  }

  /// The grids the picker offers: the hub's list (kept in the cache), else the last ones it gave, else none.
  public static func list(
    credentials: ApiCredentials?, slot: String, cache: GridLayoutCache?, http: HTTPSending = URLSessionHTTP(), log: PushKitLog? = nil
  ) async -> [SavedGrid] {
    if let layouts = await listed(credentials: credentials, slot: slot, cache: cache, http: http, log: log) { return layouts }
    return (cache?.load(slot: slot) ?? [:]).values.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
  }

  /// The hub's own list, kept in the cache; nil when it was not asked (no usable credential) or did not answer.
  static func listed(
    credentials: ApiCredentials?, slot: String, cache: GridLayoutCache?, http: HTTPSending, log: PushKitLog?,
    timeout: TimeInterval = 10, now: Date = Date()
  ) async -> [SavedGrid]? {
    let readAt = Date()
    guard let credentials, !credentials.isExpired(at: now),
      let request = GridLayoutWire.listRequest(hub: credentials.endpoint, token: credentials.token, timeout: timeout)
    else { return nil }
    guard let response = try? await http.exchange(request),
      let answer = GridLayoutWire.decodeList(status: response.status, data: response.body)
    else {
      log?.warning("grid layouts not listed", ["cached": (cache?.load(slot: slot) ?? [:]).count])
      return nil
    }
    if answer.unusable > 0 { log?.warning("grid layouts dropped", ["unusable": answer.unusable, "kept": answer.layouts.count]) }
    let layouts = answer.layouts.map(\.layout)
    cache?.save(slot: slot, layouts: layouts, readAt: readAt, log: log)
    return layouts
  }
}

/// Why a widget with a saved grid draws none.
public enum GridLayoutMessage: Error, Equatable, Sendable {
  /// Deleted, or an id that names no grid.
  case gone
  /// Picked on another server than the one the widget reads.
  case otherServer
  /// For the other widget size.
  case otherSize(GridLayoutFamily)
  /// The grid has no device.
  case empty
  /// Could not be read and nothing is cached: the widgets' own "unavailable" words.
  case unreadable
}

public enum GridLayoutDecision {
  case show(GridLayoutPlan, SavedGrid)
  case message(GridLayoutMessage)
}

public enum GridLayoutResolve {
  /// The pick against the server the widget reads: nil when it is another server's (nothing is asked of the hub).
  public static func pick(_ id: String, signedInSlot: String?) -> Result<GridLayoutPick, GridLayoutMessage> {
    guard let pick = GridLayoutPick(id: id) else { return .failure(.gone) }
    guard let signedInSlot, pick.slot == signedInSlot else { return .failure(.otherServer) }
    return .success(pick)
  }

  public static func decide(_ outcome: GridLayoutOutcome, size: LevelWidgetSize, frame: CGSize) -> GridLayoutDecision {
    switch outcome {
    case .deleted: return .message(.gone)
    case .unreadable: return .message(.unreadable)
    case .found(let layout, _):
      guard let plan = GridLayoutPlanner.plan(layout, size: size, frame: frame) else { return .message(.otherSize(layout.family)) }
      return plan.placements.isEmpty ? .message(.empty) : .show(plan, layout)
    }
  }
}

public enum GridLayoutText {
  public static func message(_ message: GridLayoutMessage, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    switch message {
    case .gone: return NativeText.text("widget.devices.layoutGone", [:], preferredLanguages: preferredLanguages)
    case .otherServer: return NativeText.text("widget.devices.layoutOtherServer", [:], preferredLanguages: preferredLanguages)
    case .empty: return NativeText.text("widget.devices.layoutEmpty", [:], preferredLanguages: preferredLanguages)
    case .unreadable: return WidgetText.devicesUnavailable(preferredLanguages: preferredLanguages)
    case .otherSize(let family):
      return NativeText.text(
        "widget.devices.layoutOtherSize", ["size": size(family, preferredLanguages)], preferredLanguages: preferredLanguages)
    }
  }

  /// "Medium · Squares": what the picker shows under a grid's name. The word says what is drawn, as the widget's own Density does
  /// (planning#1572): the hub's `compact` is four columns, Squares, and its `extended` two, Compact.
  public static func subtitle(_ layout: SavedGrid, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    let density = NativeText.text(
      layout.density == .compact ? "widget.intent.devicesDensitySquares" : "widget.intent.devicesDensityCompact", [:],
      preferredLanguages: preferredLanguages)
    return "\(size(layout.family, preferredLanguages)) · \(density)"
  }

  private static func size(_ family: GridLayoutFamily, _ languages: [String]) -> String {
    NativeText.text(family == .medium ? "widget.devices.sizeMedium" : "widget.devices.sizeLarge", [:], preferredLanguages: languages)
  }
}
