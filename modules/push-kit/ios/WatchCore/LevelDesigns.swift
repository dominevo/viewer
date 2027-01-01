import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The level designs of the devices a widget draws (planning#1417): `deviceTiles.getDeviceDesigns`, the envelope decoded whole,
// and a per-hub cache in the App Group keyed by the design's version. A design is state-free: the state of a drawing comes
// from `getTiles` and `readValues`, never from here.

/// One device's design at every level, with the maps its buttons and controls bind.
public struct LevelDesign {
  /// The pick this design is drawn for: its identity in a widget, its cache key.
  public let deviceId: Int
  /// The child device this design was read for when the pick is a container whose tile stands in for that child
  /// (planning#1507); nil when it was read for the pick itself. A design is drawn only beside a tile that agrees.
  public let standIn: Int?
  /// The value of the person's own this design was read under ("Values shown", planning#1640); nil for the automatic one. A
  /// design is drawn only in a cell that asks for that same value.
  public let ownValue: String?
  public let version: String
  public let design: WidgetDesign
  public let commands: [String: WidgetCommand]
  public let controls: [String: WidgetControl]
  /// The entry as the hub sent it (plus `standIn` when there is one): what the cache keeps.
  let raw: [String: Any]

  /// The same design read for `child` on behalf of the pick `pick`.
  func standing(for pick: Int, in child: Int?) -> LevelDesign {
    var entry = raw
    if let child { entry["standIn"] = child } else { entry["standIn"] = nil }
    return LevelDesign(
      deviceId: pick, standIn: child, ownValue: ownValue, version: version, design: design, commands: commands, controls: controls,
      raw: entry)
  }

  /// The same design as read under `value` (nil: the automatic one).
  func valued(_ value: String?) -> LevelDesign {
    var entry = raw
    if let value { entry[Self.ownValueKey] = value } else { entry[Self.ownValueKey] = nil }
    return LevelDesign(
      deviceId: deviceId, standIn: standIn, ownValue: value, version: version, design: design, commands: commands, controls: controls,
      raw: entry)
  }

  /// The field of a cached entry that says which value it was read under; the hub never sends it.
  static let ownValueKey = "ownValue"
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

  /// `known` maps a device id to the design version the client holds; an empty map is not sent. `choiceFrom` maps a device id
  /// to the container whose tile it stands in for (planning#1420); an empty map is not sent either.
  public static func request(
    hub: URL, token: String, deviceIds: [Int], known: [Int: String], locale: String, choiceFrom: [Int: Int] = [:],
    choices: [Int: String] = [:], timeout: TimeInterval = 10
  ) -> URLRequest? {
    guard !deviceIds.isEmpty, deviceIds.count <= batchLimit, deviceIds.allSatisfy({ $0 >= 0 }) else { return nil }
    var input: [String: Any] = ["deviceIds": deviceIds, "locale": locale]
    let held = known.filter { deviceIds.contains($0.key) }
    if !held.isEmpty { input["known"] = Dictionary(uniqueKeysWithValues: held.map { (String($0.key), $0.value) }) }
    let chosen = choiceFrom.filter { deviceIds.contains($0.key) }
    if !chosen.isEmpty { input["choiceFrom"] = Dictionary(uniqueKeysWithValues: chosen.map { (String($0.key), $0.value) }) }
    if let own = WatchTilesWire.ownChoices(choices, among: deviceIds) { input["choices"] = own }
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
    return LevelDesign(
      deviceId: id, standIn: entry["standIn"] as? Int, ownValue: entry[LevelDesign.ownValueKey] as? String, version: version, design: design, commands: commands, controls: controls, raw: entry)
  }
}

/// The designs of one hub, in the App Group container: a widget refresh sends what it holds as `known` and keeps the cache
/// current. One file, a section per hub slot, so a second hub never reads the first one's designs; the widgets of one hub
/// share its section, each refresh merging its own devices in.
public struct LevelDesignCache {
  public static let fileName = SlotCacheFiles.levelDesigns
  private let file: SlotSectionFile

  public init(directory: URL) { file = SlotSectionFile(directory: directory, fileName: Self.fileName) }

  public static func appGroup(bundle: Bundle = .main) -> LevelDesignCache? {
    guard let group = bundle.object(forInfoDictionaryKey: PushKitConfig.Key.appGroup) as? String, !group.isEmpty,
      let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    return LevelDesignCache(directory: directory)
  }

  public func load(slot: String) -> [Int: LevelDesign] {
    var found: [Int: LevelDesign] = [:]
    for (key, entry) in file.read()[slot] ?? [:] {
      guard let id = Int(key), let version = entry["designVersion"] as? String,
        let design = LevelDesignsWire.whole(entry, id: id, version: version)
      else { continue }
      found[id] = design
    }
    return found
  }

  /// How long a design nobody asked for stays in the section.
  static let retention: TimeInterval = 30 * 24 * 3600

  /// Merge this widget's designs into the hub's section (each as the raw entry it came as), drop `removed`, and prune what no
  /// widget has asked for within `retention`. Other widgets' designs of the same hub are never touched (`SlotSectionFile.save`).
  public func save(
    slot: String, designs: [Int: LevelDesign], removed: Set<Int> = [], readAt: Date? = nil, now: Date = Date(),
    log: PushKitLog? = nil
  ) {
    file.save(
      slot: slot, entries: Dictionary(uniqueKeysWithValues: designs.map { (String($0.key), $0.value.raw) }),
      removed: Set(removed.map(String.init)), readAt: readAt, now: now, retention: Self.retention, what: "level designs", count: "devices", log: log)
  }
}

/// The designs a widget refresh draws: the cache of the hub, brought up to date by one `getDeviceDesigns` call per 32 devices.
public enum LevelDesignsRead {
  /// One design to ask for: the pick it is drawn for and the device it is read from (the pick, or the child its tile stands in
  /// for, planning#1507).
  private struct Ask {
    let pick: Int
    let device: Int
  }

  /// A device the hub dropped (`unavailable`) is gone; one that `failed`, or whose batch did not answer, keeps its cached
  /// design; one the hub calls unchanged keeps it too (it was only asked with the versions the cache holds).
  ///
  /// `standIn` maps a pick to the child its tile stands in for: a pick it does not name is read for itself. Nil means "what the
  /// cache remembers", the guess a read made in parallel with the tiles has to use. A design is returned only when it was read
  /// for the stand-in asked, so a stale one is never drawn; a device asked as a pick and as someone's stand-in is asked in
  /// separate calls, and its two designs never meet.
  public static func read(
    credentials: ApiCredentials?, deviceIds: [Int], slot: String, cache: LevelDesignCache?, http: HTTPSending = URLSessionHTTP(),
    languages: [String] = Locale.preferredLanguages, log: PushKitLog? = nil, standIn: [Int: Int]? = nil, ownValues: [Int: String] = [:]
  ) async -> [Int: LevelDesign] {
    let readAt = Date()
    var held = cache?.load(slot: slot) ?? [:]
    let want = (standIn ?? held.compactMapValues(\.standIn)).filter { $0.key != $0.value }
    func current(_ held: [Int: LevelDesign]) -> [Int: LevelDesign] {
      held.filter { deviceIds.contains($0.key) && $0.value.standIn == want[$0.key] && $0.value.ownValue == ownValues[$0.key] }
    }
    guard let credentials, !credentials.isExpired(at: Date()) else { return current(held) }
    let locale = WatchTilesWire.locale(preferredLanguages: languages)
    var gone = Set<Int>()
    for chunk in rounds(LevelDesignsWire.batches(deviceIds).flatMap { $0 }, want) {
      var known: [Int: String] = [:]
      var choice: [Int: Int] = [:]
      // The person's own value of a pick, under the id this call asks for.
      var own: [Int: String] = [:]
      for ask in chunk {
        if let design = held[ask.pick], design.standIn == want[ask.pick], design.ownValue == ownValues[ask.pick] {
          known[ask.device] = design.version
        }
        if ask.device != ask.pick { choice[ask.device] = ask.pick }
        if let value = ownValues[ask.pick] { own[ask.device] = value }
      }
      let devices = chunk.map(\.device)
      guard let answer = await ask(credentials, devices, known, choice, own, locale, http, log) else { continue }
      let byDevice = Dictionary(uniqueKeysWithValues: chunk.map { ($0.device, $0) })
      for design in answer.designs {
        guard let asked = byDevice[design.deviceId] else { continue }
        held[asked.pick] = design.standing(for: asked.pick, in: asked.device == asked.pick ? nil : asked.device).valued(ownValues[asked.pick])
      }
      for id in answer.unavailable {
        guard let asked = byDevice[id] else { continue }
        held[asked.pick] = nil
        gone.insert(asked.pick)
      }
    }
    let kept = current(held)
    cache?.save(slot: slot, designs: kept, removed: gone, readAt: readAt, log: log)
    return kept
  }

  /// The asks in calls of at most `batchLimit`, no device twice in one call (the hub's answer is keyed by device id). With no
  /// stand-in this is the picks in order, as it always was.
  private static func rounds(_ picks: [Int], _ want: [Int: Int]) -> [[Ask]] {
    var rounds: [[Ask]] = []
    for pick in picks {
      let next = Ask(pick: pick, device: want[pick] ?? pick)
      if let at = rounds.firstIndex(where: { round in !round.contains { $0.device == next.device } }) {
        rounds[at].append(next)
      } else {
        rounds.append([next])
      }
    }
    return rounds.flatMap { round in
      stride(from: 0, to: round.count, by: LevelDesignsWire.batchLimit).map {
        Array(round[$0..<min($0 + LevelDesignsWire.batchLimit, round.count)])
      }
    }
  }

  /// The answer of one batch, or nil with the reason on the record (the status or the failure kind; no host, no device name).
  private static func ask(
    _ credentials: ApiCredentials, _ batch: [Int], _ known: [Int: String], _ choice: [Int: Int], _ own: [Int: String], _ locale: String,
    _ http: HTTPSending, _ log: PushKitLog?
  ) async -> LevelDesignAnswer? {
    guard
      let request = LevelDesignsWire.request(
        hub: credentials.endpoint, token: credentials.token, deviceIds: batch, known: known, locale: locale, choiceFrom: choice,
        choices: own)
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
