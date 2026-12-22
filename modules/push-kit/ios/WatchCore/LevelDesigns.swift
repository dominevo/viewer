import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The level designs of the devices a widget draws (planning#1417): `deviceTiles.getDeviceDesigns`, the envelope decoded whole,
// and a per-hub cache in the App Group keyed by the design's version. A design is state-free: the state of a drawing comes
// from `getTiles` and `readValues`, never from here.

/// One device's design at every level, with the maps its buttons and controls bind.
public struct LevelDesign {
  public let deviceId: Int
  public let version: String
  public let design: WidgetDesign
  public let commands: [String: WidgetCommand]
  public let controls: [String: WidgetControl]
  /// The entry as the hub sent it: what the cache keeps.
  let raw: [String: Any]
}

/// What one `getDeviceDesigns` answer says, per device.
public struct LevelDesignAnswer {
  /// Whole designs, and the version of a device the hub says it still holds as the client's.
  public let designs: [LevelDesign]
  public let unchanged: [Int: String]
  /// Gone or not visible to the caller: dropped from the widget.
  public let unavailable: Set<Int>
  /// Could not be read this time: keep what is drawn, retry at the next timeline.
  public let failed: Set<Int>
}

public enum LevelDesignsWire {
  /// The most devices one call answers.
  public static let batchLimit = 32

  public static func batches(_ ids: [Int]) -> [[Int]] {
    var seen = Set<Int>()
    let unique = ids.filter { $0 >= 0 && seen.insert($0).inserted }
    return stride(from: 0, to: unique.count, by: batchLimit).map { Array(unique[$0..<min($0 + batchLimit, unique.count)]) }
  }

  /// `known` maps a device id to the design version the client holds; an empty map is not sent.
  public static func request(
    hub: URL, token: String, deviceIds: [Int], known: [Int: String], locale: String, timeout: TimeInterval = 10
  ) -> URLRequest? {
    guard !deviceIds.isEmpty, deviceIds.count <= batchLimit, deviceIds.allSatisfy({ $0 >= 0 }) else { return nil }
    var input: [String: Any] = ["deviceIds": deviceIds, "locale": locale]
    let held = known.filter { deviceIds.contains($0.key) }
    if !held.isEmpty { input["known"] = Dictionary(uniqueKeysWithValues: held.map { (String($0.key), $0.value) }) }
    return WatchTilesWire.query(hub: hub, token: token, procedure: "getDeviceDesigns", input: input, timeout: timeout)
  }

  /// The whole envelope, or nil for a refused status or a body that is not one. A malformed entry is a `failed` device: the
  /// rest of the batch still draws.
  public static func decode(status: Int, data: Data) -> LevelDesignAnswer? {
    guard (200..<300).contains(status), let root = WatchTilesWire.payload(data) else { return nil }
    var designs: [LevelDesign] = []
    var unchanged: [Int: String] = [:]
    var failed = Set((root["failed"] as? [Int]) ?? [])
    for case let entry as [String: Any] in (root["designs"] as? [Any]) ?? [] {
      guard let id = entry["deviceId"] as? Int, let version = entry["designVersion"] as? String else { continue }
      if entry["unchanged"] as? Bool == true {
        unchanged[id] = version
      } else if let design = whole(entry, id: id, version: version) {
        designs.append(design)
      } else {
        failed.insert(id)
      }
    }
    return LevelDesignAnswer(
      designs: designs, unchanged: unchanged, unavailable: Set((root["unavailable"] as? [Int]) ?? []), failed: failed)
  }

  static func whole(_ entry: [String: Any], id: Int, version: String) -> LevelDesign? {
    func part(_ key: String) -> Data? {
      guard let value = entry[key], JSONSerialization.isValidJSONObject(value) else { return nil }
      return try? JSONSerialization.data(withJSONObject: value)
    }
    guard let design = part("design").flatMap({ try? JSONDecoder.widget().decode(WidgetDesign.self, from: $0) }),
      let commands = part("commands").flatMap({ try? JSONDecoder().decode([String: WidgetCommand].self, from: $0) }),
      let controls = part("controls").flatMap({ try? JSONDecoder().decode([String: WidgetControl].self, from: $0) })
    else { return nil }
    return LevelDesign(deviceId: id, version: version, design: design, commands: commands, controls: controls, raw: entry)
  }
}

/// The designs of one hub, in the App Group container: a widget refresh sends what it holds as `known` and keeps the cache
/// current. One file, a section per hub slot, so a second hub never reads the first one's designs; the widgets of one hub
/// share its section, each refresh merging its own devices in.
public struct LevelDesignCache {
  public static let fileName = "level-designs.json"
  private let url: URL

  public init(directory: URL) { url = directory.appendingPathComponent(Self.fileName) }

  public static func appGroup(bundle: Bundle = .main) -> LevelDesignCache? {
    guard let group = bundle.object(forInfoDictionaryKey: PushKitConfig.Key.appGroup) as? String, !group.isEmpty,
      let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    return LevelDesignCache(directory: directory)
  }

  /// slot -> device id -> the entry as the hub sent it.
  private func read() -> [String: [String: [String: Any]]] {
    guard let data = try? Data(contentsOf: url),
      let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: [String: [String: Any]]]
    else { return [:] }
    return root
  }

  public func load(slot: String) -> [Int: LevelDesign] {
    var found: [Int: LevelDesign] = [:]
    for (key, entry) in read()[slot] ?? [:] {
      guard let id = Int(key), let version = entry["designVersion"] as? String,
        let design = LevelDesignsWire.whole(entry, id: id, version: version)
      else { continue }
      found[id] = design
    }
    return found
  }

  /// How long a design nobody asked for stays in the section.
  static let retention: TimeInterval = 30 * 24 * 3600
  private static let stampKey = "cachedAt"

  /// Merge this widget's designs into the hub's section (each as the raw entry it came as, stamped `now`), drop `removed`, and
  /// prune what no widget has asked for within `retention`. Other widgets' designs of the same hub are never touched, and
  /// neither is an entry another widget stored after `readAt` (the moment this refresh read the cache): it is newer than what
  /// this refresh holds. The read-modify-write runs under a file coordinator, so two refreshes writing at once do not lose
  /// each other's entries. A write that fails costs the next refresh a full answer, nothing else; it is logged, counts only.
  public func save(
    slot: String, designs: [Int: LevelDesign], removed: Set<Int> = [], readAt: Date? = nil, now: Date = Date(),
    log: PushKitLog? = nil
  ) {
    var error: NSError?
    var failure: String?
    NSFileCoordinator().coordinate(writingItemAt: url, options: .forMerging, error: &error) { target in
      var root = self.read()
      var section = root[slot] ?? [:]
      func newerThanRead(_ id: Int) -> Bool {
        guard let readAt, let stamp = section[String(id)]?[Self.stampKey] as? Double else { return false }
        return stamp > readAt.timeIntervalSince1970
      }
      for (id, design) in designs where !newerThanRead(id) {
        var entry = design.raw
        entry[Self.stampKey] = now.timeIntervalSince1970
        section[String(id)] = entry
      }
      for id in removed where !newerThanRead(id) { section[String(id)] = nil }
      let oldest = now.timeIntervalSince1970 - Self.retention
      section = section.filter { ($0.value[Self.stampKey] as? Double ?? now.timeIntervalSince1970) >= oldest }
      root[slot] = section
      guard let data = try? JSONSerialization.data(withJSONObject: root) else {
        failure = "serialize"
        return
      }
      do { try data.write(to: target, options: .atomic) } catch { failure = "write" }
    }
    if error != nil { failure = "coordinate" }
    if let failure { log?.warning("level designs not saved", ["reason": failure, "devices": String(designs.count)]) }
  }
}

/// The designs a widget refresh draws: the cache of the hub, brought up to date by one `getDeviceDesigns` call per 32 devices.
public enum LevelDesignsRead {
  /// A device the hub dropped (`unavailable`) is gone; one that `failed`, or whose batch did not answer, keeps its cached
  /// design; one the hub calls unchanged keeps it too (it was only asked with the versions the cache holds).
  public static func read(
    credentials: ApiCredentials?, deviceIds: [Int], slot: String, cache: LevelDesignCache?, http: HTTPSending = URLSessionHTTP(),
    languages: [String] = Locale.preferredLanguages, log: PushKitLog? = nil
  ) async -> [Int: LevelDesign] {
    let readAt = Date()
    var held = cache?.load(slot: slot) ?? [:]
    guard let credentials, !credentials.isExpired(at: Date()) else { return held.filter { deviceIds.contains($0.key) } }
    let locale = WatchTilesWire.locale(preferredLanguages: languages)
    var gone = Set<Int>()
    for batch in LevelDesignsWire.batches(deviceIds) {
      let answer = await ask(credentials, batch, held, locale, http, log)
      guard let answer else { continue }
      for design in answer.designs { held[design.deviceId] = design }
      for id in answer.unavailable { held[id] = nil }
      gone.formUnion(answer.unavailable)
    }
    let kept = held.filter { deviceIds.contains($0.key) }
    cache?.save(slot: slot, designs: kept, removed: gone, readAt: readAt, log: log)
    return kept
  }

  /// The answer of one batch, or nil with the reason on the record (the status or the failure kind; no host, no device name).
  private static func ask(
    _ credentials: ApiCredentials, _ batch: [Int], _ held: [Int: LevelDesign], _ locale: String, _ http: HTTPSending,
    _ log: PushKitLog?
  ) async -> LevelDesignAnswer? {
    guard
      let request = LevelDesignsWire.request(
        hub: credentials.endpoint, token: credentials.token, deviceIds: batch, known: held.mapValues(\.version), locale: locale)
    else {
      log?.warning("level designs not asked", ["reason": "no-request", "devices": String(batch.count)])
      return nil
    }
    guard let response = try? await http.exchange(request) else {
      log?.warning("level designs unanswered", ["reason": "transport", "devices": String(batch.count)])
      return nil
    }
    let answer = LevelDesignsWire.decode(status: response.status, data: response.body)
    if answer == nil {
      let reason = (200..<300).contains(response.status) ? "undecodable" : "status-\(response.status)"
      log?.warning("level designs unanswered", ["reason": reason, "devices": String(batch.count)])
    }
    return answer
  }
}
