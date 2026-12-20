import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The Devices widgets' picker (planning#1399): the devices the hub shows the credential, by name. A device is offered
/// by its id; the name only labels it.
public struct DevicePickerEntry: Codable, Equatable, Identifiable, Sendable {
  public let id: Int
  public let name: String

  public init(id: Int, name: String) {
    self.id = id
    self.name = name
  }
}

/// The last list a hub gave, stamped with the credential slot it was read under. A list is offered only under that same
/// slot: a device id means nothing on another hub. nil slot: unstamped, offered under none.
public struct DevicePickerFile: Codable, Equatable, Sendable {
  public var slot: String?
  public var entries: [DevicePickerEntry]

  public init(slot: String? = nil, entries: [DevicePickerEntry] = []) {
    self.slot = slot
    self.entries = entries
  }
}

/// Where the last list the hub gave is kept, so a picker opened offline still offers something.
public protocol DevicePickerCache: Sendable {
  func load() -> DevicePickerFile
  func save(_ file: DevicePickerFile)
}

/// The App Group file the widget extension keeps the last list in. Only the extension writes it.
public struct DevicePickerStore: DevicePickerCache {
  public static let fileName = "device-picker.json"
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
  case hub, cache, none
}

public struct DevicePickerResult: Equatable, Sendable {
  public let entries: [DevicePickerEntry]
  public let origin: DevicePickerOrigin
}

public enum DevicePickerCatalog {
  /// The devices to offer. The hub is read first (`listSections`, then the names through `getTiles`); when it cannot be
  /// read, the last list it gave. A hub that answers "no devices" is believed: the list is empty, not the stale one.
  /// Cameras are not offered (a camera tile has no command to run). Every way to a smaller or empty list is logged with a
  /// reason and counts, never a name.
  /// `slot` is the credential slot the widget reads under: the cache is written and offered only under it.
  public static func entries(
    credentials: ApiCredentials?, slot: String?, http: HTTPSending, cache: DevicePickerCache?, log: PushKitLog?,
    languages: [String] = Locale.preferredLanguages
  ) async -> [DevicePickerEntry] {
    await read(credentials: credentials, slot: slot, http: http, cache: cache, log: log, languages: languages).entries
  }

  public static func read(
    credentials: ApiCredentials?, slot: String?, http: HTTPSending, cache: DevicePickerCache?, log: PushKitLog?,
    languages: [String] = Locale.preferredLanguages
  ) async -> DevicePickerResult {
    let read = await readHub(credentials: credentials, http: http, languages: languages)
    switch read {
    case .entries(let entries):
      if entries.isEmpty { log?.info("device picker hub has no devices", [:]) }
      if let slot {
        cache?.save(DevicePickerFile(slot: slot, entries: entries))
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

  /// The names of the picked devices of the signed-in hub. A pick no list knows (the hub is unreadable and the cache is
  /// another hub's or empty, or the hub no longer lists it) is simply absent: the caller keeps its id, so the
  /// configuration is never emptied. The cache is not rewritten by an unreadable hub.
  public static func resolve(
    picked: [String], credentials: ApiCredentials?, slot: String?, http: HTTPSending, cache: DevicePickerCache?,
    log: PushKitLog?, languages: [String] = Locale.preferredLanguages
  ) async -> [DevicePick: String] {
    let result = await read(credentials: credentials, slot: slot, http: http, cache: cache, log: log, languages: languages)
    var names: [DevicePick: String] = [:]
    if let slot { for entry in result.entries { names[DevicePick(slot: slot, deviceId: entry.id)] = entry.name } }
    var found: [DevicePick: String] = [:]
    var unresolved = 0
    for id in picked {
      guard let pick = DevicePick(id: id), let name = names[pick] else {
        unresolved += 1
        continue
      }
      found[pick] = name
    }
    if unresolved > 0 {
      log?.warning("device picker picks unresolved", ["count": unresolved, "origin": result.origin.rawValue])
      log?.flush()
    }
    return found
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
    let ids: [Int]
    switch WatchTilesWire.decodeSections(status: response.status, data: response.body) {
    case .sections(let sections): ids = sections.devices
    case .unauthorized: return .failed("sections-unauthorized")
    case .unavailable: return .failed("sections-unavailable")
    }
    var found: [DevicePickerEntry] = []
    for batch in WatchTilesWire.batches(ids) {
      guard
        let request = WatchTilesWire.batchRequest(
          hub: credentials.endpoint, token: credentials.token, deviceIds: batch,
          locale: WatchTilesWire.locale(preferredLanguages: languages), ifChangedSince: nil),
        let response = try? await http.exchange(request)
      else { return .failed("tiles-unavailable") }
      switch WatchTilesWire.decodeBatch(status: response.status, data: response.body, expected: batch.count) {
      case .tiles(let answered, _):
        found += answered.compactMap { $0 }.compactMap { tile in
          guard case .device(let id) = tile.ref else { return nil }
          return DevicePickerEntry(id: id, name: tile.name)
        }
      case .unchanged, .unavailable: return .failed("tiles-unavailable")
      case .unauthorized: return .failed("tiles-unauthorized")
      }
    }
    return .entries(found)
  }
}
