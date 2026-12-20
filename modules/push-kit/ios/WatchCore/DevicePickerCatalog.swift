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

/// Where the last list the hub gave is kept, so a picker opened offline still offers something.
public protocol DevicePickerCache: Sendable {
  func load() -> [DevicePickerEntry]
  func save(_ entries: [DevicePickerEntry])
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
  public func load() -> [DevicePickerEntry] {
    guard let data = try? Data(contentsOf: url) else { return [] }
    return (try? JSONDecoder().decode([DevicePickerEntry].self, from: data)) ?? []
  }

  public func save(_ entries: [DevicePickerEntry]) {
    guard let data = try? JSONEncoder().encode(entries) else { return }
    try? data.write(to: url, options: .atomic)
  }
}

public enum DevicePickerCatalog {
  /// The devices to offer. The hub is read first (`listSections`, then the names through `getTiles`); when it cannot be
  /// read, the last list it gave. A hub that answers "no devices" is believed: the list is empty, not the stale one.
  /// Cameras are not offered (a camera tile has no command to run). Every way to a smaller or empty list is logged with a
  /// reason and counts, never a name.
  public static func entries(
    credentials: ApiCredentials?, http: HTTPSending, cache: DevicePickerCache?, log: PushKitLog?,
    languages: [String] = Locale.preferredLanguages
  ) async -> [DevicePickerEntry] {
    let read = await readHub(credentials: credentials, http: http, languages: languages)
    switch read {
    case .entries(let entries):
      if entries.isEmpty {
        log?.info("device picker hub has no devices", [:])
      }
      cache?.save(entries)
      log?.flush()
      return entries
    case .failed(let reason):
      let cached = cache?.load() ?? []
      log?.warning("device picker hub not read", ["reason": reason, "cached": cached.count])
      if cached.isEmpty { log?.warning("device picker empty", ["reason": reason]) }
      log?.flush()
      return cached
    }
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
