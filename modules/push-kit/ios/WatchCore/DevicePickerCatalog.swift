import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The Devices widgets' picker (planning#1399): the devices the hub shows the credential, by name. A device is offered
/// by its id; the name only labels it. A child of a container (planning#1419) is named "<container> › <child>" and
/// carries its container's id and name; both are optional, so a list cached before containers were read still decodes.
public struct DevicePickerEntry: Codable, Equatable, Identifiable, Sendable {
  public let id: Int
  public let name: String
  public let containerId: Int?
  public let containerName: String?
  /// The hub's icon-catalog key for the device (`DeviceTile.icon`); absent from a list cached before icons were read.
  public let icon: String?

  public init(id: Int, name: String, containerId: Int? = nil, containerName: String? = nil, icon: String? = nil) {
    self.icon = icon
    self.id = id
    self.name = name
    self.containerId = containerId
    self.containerName = containerName
  }
}

/// One section of the picker: a container with its children, or (nil title) the devices that group nothing.
public struct DevicePickerGroup: Equatable, Sendable {
  public let title: String?
  public let entries: [DevicePickerEntry]
}

extension DevicePickerCatalog {
  public static let childSeparator = " › "

  /// The entries as sections, in the hub's order: the top-level devices first, then one section per container holding its
  /// own entry (when it has a tile, D356) and its children. A section is titled by the container's name; a container the
  /// hub gave no tile for has children but no title.
  public static func groups(_ entries: [DevicePickerEntry]) -> [DevicePickerGroup] {
    let containerIds = Set(entries.compactMap(\.containerId))
    var top: [DevicePickerEntry] = []
    var order: [Int] = []
    var byContainer: [Int: [DevicePickerEntry]] = [:]
    for entry in entries {
      let key = entry.containerId ?? (containerIds.contains(entry.id) ? entry.id : nil)
      guard let key else {
        top.append(entry)
        continue
      }
      if byContainer[key] == nil { order.append(key) }
      byContainer[key, default: []].append(entry)
    }
    var groups = top.isEmpty ? [] : [DevicePickerGroup(title: nil, entries: top)]
    for key in order {
      let members = byContainer[key] ?? []
      let title = members.compactMap(\.containerName).first ?? members.first { $0.id == key }?.name
      groups.append(DevicePickerGroup(title: title, entries: members))
    }
    return groups
  }
}

/// A container the picker can narrow to (planning#1419c): one that has children, with its own name and icon.
public struct DevicePickerContainer: Equatable, Identifiable, Sendable {
  public let id: Int
  public let name: String
  public let icon: String?
}

extension DevicePickerCatalog {
  /// The containers that have children, in the hub's order. A container with no tile of its own is named by its
  /// children's `containerName` when they carry one, and is otherwise not offered (it has no name to show).
  public static func containers(_ entries: [DevicePickerEntry]) -> [DevicePickerContainer] {
    var seen = Set<Int>()
    return entries.compactMap { entry in
      guard let id = entry.containerId, seen.insert(id).inserted else { return nil }
      let own = entries.first { $0.id == id }
      guard let name = own?.name ?? entry.containerName else { return nil }
      return DevicePickerContainer(id: id, name: name, icon: own?.icon)
    }
  }

  /// The entries a search aid shows: all of them without a container, else that container's own entry and its children.
  /// It only narrows what is OFFERED; a device already picked is resolved by id (`resolve`) and never dropped by it.
  public static func entries(_ entries: [DevicePickerEntry], in containerId: Int?) -> [DevicePickerEntry] {
    guard let containerId else { return entries }
    return entries.filter { $0.id == containerId || $0.containerId == containerId }
  }
}

/// The last list a hub gave, stamped with the credential slot it was read under. A list is offered only under that same
/// slot: a device id means nothing on another hub. nil slot: unstamped, offered under none.
public struct DevicePickerFile: Codable, Equatable, Sendable {
  public var slot: String?
  public var entries: [DevicePickerEntry]
  /// When the hub gave this list. Optional so a file written before it was kept still decodes; such a file is stale.
  public var fetchedAt: Date?

  public init(slot: String? = nil, entries: [DevicePickerEntry] = [], fetchedAt: Date? = nil) {
    self.slot = slot
    self.entries = entries
    self.fetchedAt = fetchedAt
  }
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

  /// What a lookup by id last learned of one device (`DevicePickerCatalog.lookup`): its tile's entry, or nil when the hub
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
  /// list is the fallback when it fails. Naming the picks of a configuration is not a read of the list (`lookup`).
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
    guard let file = cache?.load(), file.slot == slot else { return nil }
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

  /// The offered entries: each listed device by its tile, and under a container its children, named after it. A device
  /// whose tile the hub did not answer is not offered (a container with no tile of its own is not a pick).
  static func entries(sections: WatchSections, tiles: [Int: WatchTile]) -> [DevicePickerEntry] {
    var found: [DevicePickerEntry] = []
    var seen = Set<Int>()
    for id in sections.devices {
      guard seen.insert(id).inserted else { continue }
      let container = WatchContainers.container(id, in: sections.containers)
      let own = tiles[id]
      if let own { found.append(DevicePickerEntry(id: id, name: own.name, icon: own.icon)) }
      guard let container else { continue }
      for child in container.childIds where child != id && seen.insert(child).inserted {
        guard let tile = tiles[child] else { continue }
        let name = own.map { $0.name + childSeparator + tile.name } ?? tile.name
        found.append(DevicePickerEntry(id: child, name: name, containerId: id, containerName: own?.name, icon: tile.icon))
      }
    }
    return found
  }
}
