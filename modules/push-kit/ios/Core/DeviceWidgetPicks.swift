import Foundation

// The devices the installed Devices widgets show (planning#1418). The app builds the value catalogue only for these: a
// widget's picks are an AppIntent configuration only the widget extension can decode, so the extension records them here
// whenever it builds a timeline, and the app asks which widget kinds are installed (`WidgetCenter`) before it reads them.

/// The picks of each Devices widget kind (`<slot>:<deviceId>` string -> when the extension last saw it, as seconds since
/// 1970). Several widgets of one kind (two grids) each add theirs; a pick no widget has built for `lifetime` is forgotten.
public struct DeviceWidgetPicksFile: Codable, Equatable, Sendable {
  public var kinds: [String: [String: Double]]

  /// How long a pick outlives the last timeline that named it: a widget that is not on screen rebuilds rarely.
  public static let lifetime: TimeInterval = 14 * 86_400
  /// A pick already on file is touched only after this long, so a timeline rebuilt every few minutes writes nothing.
  public static let touchAfter: TimeInterval = 86_400

  public init(kinds: [String: [String: Double]] = [:]) { self.kinds = kinds }

  /// The device ids of hub `slot` picked by the widgets of `installedKinds`, in no particular order, once each. A kind that
  /// is not installed any more is ignored: its picks are stale.
  public func deviceIds(slot: String, installedKinds: Set<String>) -> [Int] {
    var seen = Set<Int>()
    var out: [Int] = []
    for kind in kinds.keys.sorted() where installedKinds.contains(kind) {
      for id in (kinds[kind] ?? [:]).keys.sorted() {
        guard let pick = parse(id), pick.slot == slot, seen.insert(pick.deviceId).inserted else { continue }
        out.append(pick.deviceId)
      }
    }
    return out.sorted()
  }

  private func parse(_ id: String) -> (slot: String, deviceId: Int)? {
    guard let colon = id.lastIndex(of: ":"), colon != id.startIndex, let deviceId = Int(id[id.index(after: colon)...]), deviceId >= 0
    else { return nil }
    return (String(id[id.startIndex..<colon]), deviceId)
  }
}

public struct DeviceWidgetPicksStore: Sendable {
  public static let fileName = "device-widget-picks.json"
  private let url: URL

  public init(directory: URL) { url = directory.appendingPathComponent(Self.fileName) }

  public static func appGroup(bundle: Bundle = .main) -> DeviceWidgetPicksStore? {
    guard let group = bundle.object(forInfoDictionaryKey: PushKitConfig.Key.appGroup) as? String, !group.isEmpty,
      let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    return DeviceWidgetPicksStore(directory: directory)
  }

  public func load() -> DeviceWidgetPicksFile {
    guard let data = try? Data(contentsOf: url) else { return DeviceWidgetPicksFile() }
    return (try? JSONDecoder().decode(DeviceWidgetPicksFile.self, from: data)) ?? DeviceWidgetPicksFile()
  }

  /// Notes the picks of `kind`. The file is written only when a pick is new or gone stale, never for a rebuild that saw
  /// what it already holds. True when it was written.
  @discardableResult
  public func record(kind: String, picks: [String], now: Date = Date()) -> Bool {
    // Several timeline builds (one per widget kind) run at once: the read-modify-write holds an advisory lock, so a kind
    // never overwrites what another recorded between this one's read and write.
    let descriptor = open(url.appendingPathExtension("lock").path, O_CREAT | O_RDWR, 0o600)
    if descriptor >= 0 { flock(descriptor, LOCK_EX) }
    defer { if descriptor >= 0 { flock(descriptor, LOCK_UN); close(descriptor) } }
    var file = load()
    let stamp = now.timeIntervalSince1970
    var known = file.kinds[kind] ?? [:]
    var dirty = false
    for id in picks where known[id].map({ stamp - $0 >= DeviceWidgetPicksFile.touchAfter }) ?? true {
      known[id] = stamp
      dirty = true
    }
    for (id, seen) in known where stamp - seen >= DeviceWidgetPicksFile.lifetime {
      known[id] = nil
      dirty = true
    }
    guard dirty else { return false }
    file.kinds[kind] = known
    guard let data = try? JSONEncoder().encode(file) else { return false }
    return (try? data.write(to: url, options: .atomic)) != nil
  }
}
