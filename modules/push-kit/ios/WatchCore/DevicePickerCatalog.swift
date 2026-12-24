import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The Devices widgets' picker (planning#1399): the devices the hub shows the credential, by name. A device is offered
/// by its id; the name only labels it, and is always the device's own (planning#1546). What tells two devices of the same
/// name apart is the subtitle: the container a child belongs to, the room, the add-on. Each is nil when it is not known.
public struct DevicePickerEntry: Codable, Equatable, Identifiable, Sendable {
  public let id: Int
  public let name: String
  /// The name of the container the device is directly under.
  public let containerName: String?
  /// The hub's icon-catalog key for the device (`DeviceTile.icon`); absent from a list cached before icons were read.
  public let icon: String?
  /// The name of the device's own room. nil for a container's child under a hub that does not send the children's rooms:
  /// the container's room is never shown as the child's.
  public let room: String?
  /// The display name of the add-on the device comes from; nil under a hub that does not say.
  public let source: String?

  public init(
    id: Int, name: String, containerName: String? = nil, icon: String? = nil, room: String? = nil, source: String? = nil
  ) {
    self.icon = icon
    self.id = id
    self.name = name
    self.containerName = containerName
    self.room = room
    self.source = source
  }

  /// What is known besides the name, in the order it is shown.
  var details: [String] { [containerName, room, source].compactMap { $0 } }

  /// The row's second line, or nil when nothing is known.
  public var subtitle: String? { details.isEmpty ? nil : details.joined(separator: " · ") }
}

extension DevicePickerCatalog {
  /// The entries a search offers, in the list's order: every whitespace-separated word of the query is somewhere in the
  /// name or in one part of the subtitle, whatever its case and diacritics. An empty query offers them all.
  public static func matching(_ entries: [DevicePickerEntry], query: String) -> [DevicePickerEntry] {
    let words = folded(query).split(whereSeparator: \.isWhitespace)
    guard !words.isEmpty else { return entries }
    return entries.filter { entry in
      let fields = ([entry.name] + entry.details).map(folded)
      return words.allSatisfy { word in fields.contains { $0.contains(word) } }
    }
  }

  private static func folded(_ text: String) -> String {
    text.folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil)
  }
}

/// The last list a hub gave, stamped with the credential slot it was read under. A list is offered only under that same
/// slot: a device id means nothing on another hub. nil slot: unstamped, offered under none.
public struct DevicePickerFile: Codable, Equatable, Sendable {
  /// What the entries of a list mean. 2: each device under its own name (planning#1546). A file with none is older: it
  /// may give a container's name to its first child, so a row says one device and picks another.
  public static let currentFormat = 2

  public var slot: String?
  public var entries: [DevicePickerEntry]
  /// When the hub gave this list. Optional so a file written before it was kept still decodes; such a file is stale.
  public var fetchedAt: Date?
  /// nil in a file written before formats were kept.
  public private(set) var format: Int?

  public init(slot: String? = nil, entries: [DevicePickerEntry] = [], fetchedAt: Date? = nil) {
    self.slot = slot
    self.entries = entries
    self.fetchedAt = fetchedAt
    format = Self.currentFormat
  }

  /// A list of another format is as good as none, offline too: a wrong name would have the viewer pick the wrong device.
  var isCurrent: Bool { format == Self.currentFormat }
}

/// The list this extension process last used, per slot, so a keystroke in the search never reads the file or the hub.
public final class DevicePickerMemo: @unchecked Sendable {
  private let lock = NSLock()
  private var files: [String: DevicePickerFile] = [:]

  public init() {}

  func file(slot: String) -> DevicePickerFile? {
    lock.lock()
    defer { lock.unlock() }
    return files[slot]
  }

  func remember(_ file: DevicePickerFile) {
    guard let slot = file.slot else { return }
    lock.lock()
    files[slot] = file
    lock.unlock()
  }

  /// What a lookup by id last learned of one device (`DevicePickerCatalog.resolve`): its tile's entry, or nil when the hub
  /// named none or did not answer, each until `until`. Kept apart from `files`: a looked-up device is not the hub's list.
  struct Looked {
    let entry: DevicePickerEntry?
    let until: Date
  }

  private var looked: [String: [Int: Looked]] = [:]
  private var lookupLoggedAt: [String: Date] = [:]

  /// What is still remembered of `id` at `now`; nil when it was never asked or the memory expired.
  func looked(slot: String, id: Int, now: Date) -> Looked? {
    lock.lock()
    defer { lock.unlock() }
    guard let found = looked[slot]?[id], now < found.until else { return nil }
    return found
  }

  func remember(slot: String, looked found: [Int: Looked], now: Date) {
    lock.lock()
    defer { lock.unlock() }
    var kept = (looked[slot] ?? [:]).filter { now < $0.value.until }
    for (id, value) in found { kept[id] = value }
    looked[slot] = kept
  }

  /// Whether a lookup that asked nothing of the hub may write its line: once per `window` and slot.
  func lookupLineDue(slot: String, now: Date, window: TimeInterval) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if let last = lookupLoggedAt[slot], (0..<window).contains(now.timeIntervalSince(last)) { return false }
    lookupLoggedAt[slot] = now
    return true
  }
}

/// Where the last list the hub gave is kept, so a picker opened offline still offers something.
public protocol DevicePickerCache: Sendable {
  func load() -> DevicePickerFile
  func save(_ file: DevicePickerFile)
}

/// The App Group file the widget extension keeps the last list in. Only the extension writes it.
public struct DevicePickerStore: DevicePickerCache {
  public static let fileName = SlotCacheFiles.devicePicker
  private let url: URL

  public init(directory: URL) { url = directory.appendingPathComponent(Self.fileName) }

  public static func appGroup(bundle: Bundle = .main) -> DevicePickerStore? {
    guard let group = bundle.object(forInfoDictionaryKey: PushKitConfig.Key.appGroup) as? String, !group.isEmpty,
      let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    return DevicePickerStore(directory: directory)
  }

  /// An absent or unreadable file is an empty cache.
  public func load() -> DevicePickerFile {
    guard let data = try? Data(contentsOf: url) else { return DevicePickerFile() }
    return (try? JSONDecoder().decode(DevicePickerFile.self, from: data)) ?? DevicePickerFile()
  }

  public func save(_ file: DevicePickerFile) {
    guard let data = try? JSONEncoder().encode(file) else { return }
    try? data.write(to: url, options: .atomic)
  }
}

/// Where the offered devices came from.
public enum DevicePickerOrigin: String, Sendable {
  /// `fresh`: the cache was written within the freshness window, so the hub was not asked.
  case hub, cache, fresh, none
}

/// How a read may use what it already has.
public enum DevicePickerPolicy: Sendable {
  /// Opening the picker: a list younger than the freshness window is served; otherwise the hub is read, and the last
  /// list is the fallback when it fails. Naming the picks of a configuration is not a read of the list (`resolve`).
  case refresh
  /// Typing in the search: the list already in memory or in the cache, whatever its age; the hub only when there is none.
  case search
}

public struct DevicePickerResult: Equatable, Sendable {
  public let entries: [DevicePickerEntry]
  public let origin: DevicePickerOrigin
}

public enum DevicePickerCatalog {
  /// How long a cached list is served without asking the hub again.
  public static let freshWindow: TimeInterval = 60

  /// The devices to offer. The hub is read first (`listSections`, then the names through `getTiles`); when it cannot be
  /// read, the last list it gave. A hub that answers "no devices" is believed: the list is empty, not the stale one.
  /// Cameras are not offered (a camera tile has no command to run). Every way to a smaller or empty list is logged with a
  /// reason and counts, never a name.
  /// `slot` is the credential slot the widget reads under: the cache is written and offered only under it.
  public static func entries(
    credentials: ApiCredentials?, slot: String?, http: HTTPSending, cache: DevicePickerCache?, log: PushKitLog?,
    languages: [String] = Locale.preferredLanguages, policy: DevicePickerPolicy = .refresh, memo: DevicePickerMemo? = nil,
    now: Date = Date()
  ) async -> [DevicePickerEntry] {
    await read(
      credentials: credentials, slot: slot, http: http, cache: cache, log: log, languages: languages, policy: policy,
      memo: memo, now: now
    ).entries
  }

  public static func read(
    credentials: ApiCredentials?, slot: String?, http: HTTPSending, cache: DevicePickerCache?, log: PushKitLog?,
    languages: [String] = Locale.preferredLanguages, policy: DevicePickerPolicy = .refresh, memo: DevicePickerMemo? = nil,
    now: Date = Date()
  ) async -> DevicePickerResult {
    if let held = held(slot: slot, cache: cache, memo: memo)?.file {
      switch policy {
      case .search where !held.entries.isEmpty:
        return DevicePickerResult(entries: held.entries, origin: .cache)
      case .refresh, .search:
        if let at = held.fetchedAt, (0..<freshWindow).contains(now.timeIntervalSince(at)) {
          return DevicePickerResult(entries: held.entries, origin: .fresh)
        }
      }
    }
    let read = await readHub(credentials: credentials, http: http, languages: languages)
    switch read {
    case .entries(let entries):
      if entries.isEmpty { log?.info("device picker hub has no devices", [:]) }
      if let slot {
        let file = DevicePickerFile(slot: slot, entries: entries, fetchedAt: now)
        cache?.save(file)
        memo?.remember(file)
      } else {
        log?.warning("device picker not cached", ["reason": "no-slot"])
      }
      log?.flush()
      return DevicePickerResult(entries: entries, origin: .hub)
    case .failed(let reason):
      let cached = cachedEntries(cache, slot: slot, log: log)
      log?.warning("device picker hub not read", ["reason": reason, "cached": cached.count])
      if cached.isEmpty { log?.warning("device picker empty", ["reason": reason]) }
      log?.flush()
      return DevicePickerResult(entries: cached, origin: cached.isEmpty ? .none : .cache)
    }
  }

  /// The list already at hand under this slot, the process memo before the file; the file is remembered when it is read.
  /// Quiet: a list of another hub is the hub read's business to log.
  static func held(slot: String?, cache: DevicePickerCache?, memo: DevicePickerMemo?) -> (file: DevicePickerFile, fromMemo: Bool)? {
    guard let slot else { return nil }
    if let remembered = memo?.file(slot: slot) { return (remembered, true) }
    guard let file = cache?.load(), file.slot == slot, file.isCurrent else { return nil }
    memo?.remember(file)
    return (file, false)
  }

  /// The cached list, only when it was written under this slot; otherwise nothing, with the reason.
  private static func cachedEntries(_ cache: DevicePickerCache?, slot: String?, log: PushKitLog?) -> [DevicePickerEntry] {
    guard let file = cache?.load() else { return [] }
    guard let slot, file.slot == slot else {
      if !file.entries.isEmpty {
        let reason = slot == nil ? "no-slot" : file.slot == nil ? "unstamped" : "slot-mismatch"
        log?.warning("device picker cache other hub", ["reason": reason, "cached": file.entries.count])
      }
      return []
    }
    guard file.isCurrent else {
      log?.warning("device picker cache older format", ["cached": file.entries.count])
      return []
    }
    return file.entries
  }

  private enum Read {
    case entries([DevicePickerEntry])
    case failed(String)
  }

  private static func readHub(credentials: ApiCredentials?, http: HTTPSending, languages: [String]) async -> Read {
    guard let credentials, !credentials.isExpired(at: Date()) else { return .failed("no-credential") }
    guard let request = WatchTilesWire.sectionsRequest(hub: credentials.endpoint, token: credentials.token),
      let response = try? await http.exchange(request)
    else { return .failed("sections-unavailable") }
    let sections: WatchSections
    switch WatchTilesWire.decodeSections(status: response.status, data: response.body) {
    case .sections(let found): sections = found
    case .unauthorized: return .failed("sections-unauthorized")
    case .unavailable: return .failed("sections-unavailable")
    }
    var ids = sections.devices
    for container in sections.containers { for child in container.childIds where !ids.contains(child) { ids.append(child) } }
    // The batches of one wave are asked together and judged in request order, so the read fails on the same batch, with
    // the same reason, as when they were asked one at a time; a failed wave asks no further one.
    let batches = WatchTilesWire.batches(ids)
    let locale = WatchTilesWire.locale(preferredLanguages: languages)
    var tiles: [Int: WatchTile] = [:]
    var next = 0
    while next < batches.count {
      let wave = Array(batches[next..<min(next + concurrentBatches, batches.count)])
      next += wave.count
      let answered = await withTaskGroup(of: (Int, TileBatch).self) { group -> [Int: TileBatch] in
        for (index, batch) in wave.enumerated() {
          group.addTask { (index, await tileBatch(batch, credentials: credentials, http: http, locale: locale, timeout: 10)) }
        }
        var byIndex: [Int: TileBatch] = [:]
        for await (index, answer) in group { byIndex[index] = answer }
        return byIndex
      }
      for index in wave.indices {
        switch answered[index] {
        case .tiles(let found)?: tiles.merge(found) { first, _ in first }
        case .failed(let reason)?: return .failed(reason)
        case nil: return .failed("tiles-unavailable")
        }
      }
    }
    return .entries(entries(sections: sections, tiles: tiles))
  }

  /// How many `getTiles` batches the full read has in flight at once.
  public static let concurrentBatches = 4

  enum TileBatch {
    case tiles([Int: WatchTile])
    case failed(String)
  }

  /// One `getTiles` batch (1 to `batchLimit` ids), by the id ASKED (the answer keeps the request's order and length). Never
  /// by the tile's own `ref`: a container answers with the tile of the child it stands for, so its ref is that child's
  /// (planning#1546). A device the hub does not show is simply not in it.
  static func tileBatch(
    _ batch: [Int], credentials: ApiCredentials, http: HTTPSending, locale: String, timeout: TimeInterval
  ) async -> TileBatch {
    guard
      let request = WatchTilesWire.batchRequest(
        hub: credentials.endpoint, token: credentials.token, deviceIds: batch, locale: locale, ifChangedSince: nil, timeout: timeout),
      let response = try? await http.exchange(request)
    else { return .failed("tiles-unavailable") }
    switch WatchTilesWire.decodeBatch(status: response.status, data: response.body, expected: batch.count) {
    case .tiles(let answered, _):
      var tiles: [Int: WatchTile] = [:]
      for (id, tile) in zip(batch, answered) {
        guard let tile, case .device = tile.ref else { continue }
        tiles[id] = tile
      }
      return .tiles(tiles)
    case .unchanged, .unavailable: return .failed("tiles-unavailable")
    case .unauthorized: return .failed("tiles-unauthorized")
    }
  }

  /// The offered entries, one flat list in the hub's order: each listed device followed by everything under it, then what
  /// is under each camera (a camera itself is never offered), then what is under a container listed nowhere else, so
  /// every device asked for has a row. A device is offered once, at its first place, by its own tile; one whose tile the
  /// hub did not answer is not offered, and what is under it still is. A child's room is its own or none, never its
  /// container's.
  static func entries(sections: WatchSections, tiles: [Int: WatchTile]) -> [DevicePickerEntry] {
    let cameras = Set(sections.cameras)
    let children = Dictionary(sections.containers.map { ($0.id, $0.childIds) }, uniquingKeysWith: { first, _ in first })
    var found: [DevicePickerEntry] = []
    var seen = Set<Int>()

    func offer(_ id: Int, room: String?, parent: Int?) {
      guard !cameras.contains(id), let tile = tiles[id], !isCamera(tile, asked: id) else { return }
      found.append(
        DevicePickerEntry(
          id: id, name: tile.name, containerName: parent.flatMap { tiles[$0]?.name }, icon: tile.icon, room: room,
          source: sections.sourceName(of: id)))
    }
    func descend(from parent: Int) {
      for child in children[parent] ?? [] where seen.insert(child).inserted {
        offer(child, room: sections.childRoomName(of: child), parent: parent)
        descend(from: child)
      }
    }

    for id in sections.devices where seen.insert(id).inserted {
      offer(id, room: sections.roomName(of: id), parent: nil)
      descend(from: id)
    }
    for id in sections.cameras where seen.insert(id).inserted { descend(from: id) }
    // Containers listed nowhere: the outermost first, so an inner one is met as a child whatever the order they came in.
    // What is left then only holds each other, and each of those was asked for as a child.
    let held = WatchContainers.childIds(sections.containers)
    for container in sections.containers where !held.contains(container.id) && seen.insert(container.id).inserted {
      descend(from: container.id)
    }
    for container in sections.containers where seen.insert(container.id).inserted {
      offer(container.id, room: sections.childRoomName(of: container.id), parent: nil)
      descend(from: container.id)
    }
    return found
  }

  /// Whether the device asked for is itself a camera: the hub names one held by a container only among its children, never
  /// in `cameras`. A container that stands for its camera answers with the camera's tile, whose `ref` is the camera: that
  /// container is not one.
  private static func isCamera(_ tile: WatchTile, asked id: Int) -> Bool { tile.isCamera && tile.ref == .device(id) }
}
