import Foundation

// What the hub answers to the system widgets (planning#1667): the devices that ask for something, the system summary, the
// cluster and the recordings. Read leniently and truthfully: a word or a field this build does not know never fails the
// answer, and a number that is missing is `nil`, never 0.

/// Which summary a `system` source shows. The raw values are the document's words (`WidgetSource.view`).
public enum SystemView: String, CaseIterable, Sendable {
  case batteries, consumables, offline
  /// The three families in one widget.
  case attention
  case summary, cluster, recordings
  /// How full the fullest storage is: a circle of its own, read from the summary.
  case storage

  /// The hub answers these to administrators only.
  public var needsAdmin: Bool {
    switch self {
    case .batteries, .consumables, .offline, .attention: return false
    case .summary, .cluster, .recordings, .storage: return true
    }
  }

  /// The device families a view of A asks for.
  public var families: [SystemFamilyKind] {
    switch self {
    case .batteries: return [.batteries]
    case .consumables: return [.consumables]
    case .offline: return [.offline]
    case .attention: return SystemFamilyKind.allCases
    default: return []
    }
  }
}

public enum SystemFamilyKind: String, CaseIterable, Sendable {
  case batteries, consumables, offline
}

extension WidgetDesign {
  /// The `system` source, when the design is one of the system widgets.
  public var systemSource: WidgetSource? { sources.first { $0.kind == .system } }
  public var isSystem: Bool { systemSource != nil }
  /// The summary it shows; nil for a word a newer app wrote.
  public var systemView: SystemView? { systemSource?.view.flatMap(SystemView.init(rawValue:)) }
}

// MARK: Lenient reading

/// An element that cannot be read is left out, never the list.
private struct Lossy<T: Decodable>: Decodable {
  let value: T?
  init(from decoder: Decoder) throws { value = try? T(from: decoder) }
}

extension KeyedDecodingContainer {
  fileprivate func lossyList<T: Decodable>(_ key: Key) -> [T] {
    ((try? decodeIfPresent([Lossy<T>].self, forKey: key)) ?? nil ?? []).compactMap(\.value)
  }

  /// Milliseconds since 1970.
  fileprivate func instant(_ key: Key) -> Date? {
    let ms: Double? = optionalToken(key)
    return ms.map { Date(timeIntervalSince1970: $0 / 1000) }
  }
}

// MARK: Shared pieces

/// A hub word, translated in the app. A word this build does not know is kept as it is.
public enum SystemWord: Equatable, Sendable, Decodable {
  case low, critical, empty, full, replace, offline, waiting, failed
  case unknown(String)

  public init(from decoder: Decoder) throws {
    let word = try decoder.singleValueContainer().decode(String.self)
    switch word {
    case "low": self = .low
    case "critical": self = .critical
    case "empty": self = .empty
    case "full": self = .full
    case "replace": self = .replace
    case "offline": self = .offline
    case "waiting": self = .waiting
    case "failed": self = .failed
    default: self = .unknown(word)
    }
  }
}

/// How a part is, as the hub says it: the app has no thresholds. A word this build does not know is `unknown`.
public enum SystemState: String, Sendable, Decodable {
  case fine, attention, unknown

  public init(from decoder: Decoder) throws {
    self = SystemState(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .unknown
  }
}

public struct SystemLevel: Equatable, Sendable, Decodable {
  public let value: Double
  public let unit: String

  private enum Key: String, CodingKey { case value, unit }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    value = try container.decode(Double.self, forKey: .value)
    unit = container.token(.unit, "")
  }
}

public struct SystemItem: Equatable, Sendable, Decodable {
  public let key: String?
  public let name: String

  private enum Key: String, CodingKey { case key, name }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    key = container.optionalToken(.key)
    name = try container.decode(String.self, forKey: .name)
  }
}

// MARK: A. getDeviceAttention

public struct SystemAttentionRow: Equatable, Sendable, Decodable {
  public let deviceId: Int?
  public let name: String
  public let place: String?
  public let item: SystemItem?
  public let level: SystemLevel?
  public let word: SystemWord?
  public let since: Date?

  private enum Key: String, CodingKey { case deviceId, name, place, item, level, word, since }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    deviceId = container.optionalToken(.deviceId)
    name = try container.decode(String.self, forKey: .name)
    place = container.optionalToken(.place)
    item = container.optionalToken(.item)
    level = container.optionalToken(.level)
    word = container.optionalToken(.word)
    since = container.instant(.since)
  }
}

public struct SystemFamily: Equatable, Sendable {
  public let threshold: Double?
  public let total: Int
  /// How many could not be read; nil when the hub did not say.
  public let unread: Int?
  public let rows: [SystemAttentionRow]
}

/// A part the hub read, or could not read at all.
public enum SystemRead<Value: Equatable & Sendable>: Equatable, Sendable {
  case read(Value)
  case unread

  public var value: Value? {
    if case .read(let value) = self { return value }
    return nil
  }
}

extension SystemRead: Decodable where Value: Decodable {
  private enum Key: String, CodingKey { case state }

  /// Only `state: read` with the numbers it promises is read; everything else is "not read", never a zero.
  public init(from decoder: Decoder) throws {
    let state: String? = try decoder.container(keyedBy: Key.self).optionalToken(.state)
    guard state == "read", let value = try? Value(from: decoder) else {
      self = .unread
      return
    }
    self = .read(value)
  }
}

extension SystemFamily: Decodable {
  private enum Key: String, CodingKey { case threshold, total, unread, rows }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    threshold = container.optionalToken(.threshold)
    total = try container.decode(Int.self, forKey: .total)
    unread = container.optionalToken(.unread)
    rows = container.lossyList(.rows)
  }
}

public struct SystemAttention: Equatable, Sendable, Decodable {
  public let checkedAt: Date
  public let freshUntil: Date
  /// A family that was not asked for, or that the answer does not carry, is absent.
  public let families: [SystemFamilyKind: SystemRead<SystemFamily>]

  private enum Key: String, CodingKey { case families }
  private enum FamilyKey: String, CodingKey { case batteries, consumables, offline }

  public init(from decoder: Decoder) throws {
    let stamp = try SystemStamp(from: decoder)
    checkedAt = stamp.checkedAt
    freshUntil = stamp.freshUntil
    let container = try decoder.container(keyedBy: Key.self).nestedContainer(keyedBy: FamilyKey.self, forKey: .families)
    var read: [SystemFamilyKind: SystemRead<SystemFamily>] = [:]
    read[.batteries] = container.optionalToken(.batteries)
    read[.consumables] = container.optionalToken(.consumables)
    read[.offline] = container.optionalToken(.offline)
    families = read
  }

  /// A family that was asked for and is not in the answer was not read.
  public func family(_ kind: SystemFamilyKind) -> SystemRead<SystemFamily> { families[kind] ?? .unread }
}

/// When an answer was checked and until when it counts as current. An answer with no `freshUntil` is current for a quarter
/// of an hour, the hub's own measure.
struct SystemStamp: Decodable {
  static let freshness: TimeInterval = 15 * 60
  let checkedAt: Date
  let freshUntil: Date

  private enum Key: String, CodingKey { case checkedAt, freshUntil }

  init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    checkedAt = Date(timeIntervalSince1970: try container.decode(Double.self, forKey: .checkedAt) / 1000)
    freshUntil = container.instant(.freshUntil) ?? checkedAt.addingTimeInterval(Self.freshness)
  }
}

// MARK: B. getSystemSummary

public struct SystemWorst: Equatable, Sendable, Decodable {
  public let name: String
  public let item: SystemItem?
  public let version: String?
  public let level: SystemLevel?
  public let word: SystemWord?
  public let since: Date?

  private enum Key: String, CodingKey { case name, item, version, level, word, since }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    name = try container.decode(String.self, forKey: .name)
    item = container.optionalToken(.item)
    version = container.optionalToken(.version)
    level = container.optionalToken(.level)
    word = container.optionalToken(.word)
    since = container.instant(.since)
  }
}

public struct SystemPart: Equatable, Sendable, Decodable {
  public let state: SystemState
  public let count: Int?
  public let unread: Int?
  public let worst: [SystemWorst]
  /// Storage only: the class `usedPercent` and `freeBytes` belong to, the fullest one. Not always the first of `worst`.
  public let storageClass: String?
  public let usedPercent: Double?
  public let freeBytes: Double?

  /// A part the answer does not carry: not known.
  static let missing = SystemPart()

  private init() {
    state = .unknown
    count = nil
    unread = nil
    worst = []
    storageClass = nil
    usedPercent = nil
    freeBytes = nil
  }

  private enum Key: String, CodingKey { case state, count, unread, worst, storageClass = "class", usedPercent, freeBytes }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    state = container.token(.state, SystemState.unknown)
    count = container.optionalToken(.count)
    unread = container.optionalToken(.unread)
    worst = container.lossyList(.worst)
    storageClass = container.optionalToken(.storageClass)
    usedPercent = container.optionalToken(.usedPercent)
    freeBytes = container.optionalToken(.freeBytes)
  }
}

public enum SystemPartKind: String, CaseIterable, Sendable {
  case batteries, consumables, offline, nodesDown, updates, storage
}

public struct SystemSummary: Equatable, Sendable, Decodable {
  public let checkedAt: Date
  public let freshUntil: Date
  private let parts: [SystemPartKind: SystemPart]

  private enum Key: String, CodingKey { case batteries, consumables, offline, nodesDown, updates, storage }

  public init(from decoder: Decoder) throws {
    let stamp = try SystemStamp(from: decoder)
    checkedAt = stamp.checkedAt
    freshUntil = stamp.freshUntil
    let container = try decoder.container(keyedBy: Key.self)
    var read: [SystemPartKind: SystemPart] = [:]
    for kind in SystemPartKind.allCases {
      guard let key = Key(rawValue: kind.rawValue) else { continue }
      read[kind] = container.optionalToken(key)
    }
    parts = read
  }

  public func part(_ kind: SystemPartKind) -> SystemPart { parts[kind] ?? .missing }
}

// MARK: C. getClusterSummary

public struct SystemNode: Equatable, Sendable, Decodable {
  public let name: String
  public let isHub: Bool
  public let online: Bool
  public let downSince: Date?
  public let cpuPercent: Double?
  public let cpuState: SystemState
  public let memoryPercent: Double?
  public let memoryState: SystemState

  private enum Key: String, CodingKey { case name, isHub, online, downSince, cpuPercent, cpuState, memoryPercent, memoryState }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    name = try container.decode(String.self, forKey: .name)
    isHub = container.token(.isHub, false)
    online = try container.decode(Bool.self, forKey: .online)
    downSince = container.instant(.downSince)
    cpuPercent = container.optionalToken(.cpuPercent)
    cpuState = container.token(.cpuState, SystemState.unknown)
    memoryPercent = container.optionalToken(.memoryPercent)
    memoryState = container.token(.memoryState, SystemState.unknown)
  }
}

public struct SystemNodes: Equatable, Sendable, Decodable {
  public let total: Int
  public let online: Int
  /// False: some nodes are not known to the hub, so "all on" cannot be said.
  public let complete: Bool
  public let rows: [SystemNode]

  private enum Key: String, CodingKey { case total, online, complete, rows }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    total = try container.decode(Int.self, forKey: .total)
    online = try container.decode(Int.self, forKey: .online)
    complete = container.token(.complete, false)
    rows = container.lossyList(.rows)
  }
}

public struct SystemAnalysis: Equatable, Sendable, Decodable {
  public let framesPerSecond: Double?
  public let camerasAnalysed: Int?
  public let camerasTotal: Int?
  /// Nodes that did not tell their load: the numbers are without them.
  public let unread: Int?

  private enum Key: String, CodingKey { case framesPerSecond, camerasAnalysed, camerasTotal, unread }

  static let missing = SystemAnalysis()

  private init() {
    framesPerSecond = nil
    camerasAnalysed = nil
    camerasTotal = nil
    unread = nil
  }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    framesPerSecond = container.optionalToken(.framesPerSecond)
    camerasAnalysed = container.optionalToken(.camerasAnalysed)
    camerasTotal = container.optionalToken(.camerasTotal)
    unread = container.optionalToken(.unread)
  }
}

public struct SystemHottest: Equatable, Sendable, Decodable {
  public let celsius: Double
  public let nodeName: String
}

public struct SystemCluster: Equatable, Sendable, Decodable {
  public let checkedAt: Date
  public let freshUntil: Date
  public let nodes: SystemRead<SystemNodes>
  public let analysis: SystemAnalysis
  public let hottest: SystemHottest?

  private enum Key: String, CodingKey { case nodes, analysis, hottest }

  public init(from decoder: Decoder) throws {
    let stamp = try SystemStamp(from: decoder)
    checkedAt = stamp.checkedAt
    freshUntil = stamp.freshUntil
    let container = try decoder.container(keyedBy: Key.self)
    nodes = container.token(.nodes, .unread)
    analysis = container.token(.analysis, .missing)
    hottest = container.optionalToken(.hottest)
  }
}

// MARK: D. getRecordingSummary

public struct SystemCamera: Equatable, Sendable, Decodable {
  public enum State: String, Sendable, Decodable {
    case stopped, recording
    /// Recording is set up, but only on an event or a schedule that is not open now: not a fault.
    case waiting
    case unread

    public init(from decoder: Decoder) throws {
      self = State(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .unread
    }
  }

  public let deviceId: Int?
  public let name: String
  public let state: State
  public let stoppedSince: Date?
  public let daysKept: Double?

  private enum Key: String, CodingKey { case deviceId, name, state, stoppedSince, daysKept }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    deviceId = container.optionalToken(.deviceId)
    name = try container.decode(String.self, forKey: .name)
    state = container.token(.state, State.unread)
    stoppedSince = container.instant(.stoppedSince)
    daysKept = container.optionalToken(.daysKept)
  }
}

public struct SystemCameras: Equatable, Sendable, Decodable {
  public let total: Int
  public let recording: Int
  public let stopped: Int?
  public let waiting: Int?
  public let unread: Int?
  public let rows: [SystemCamera]

  private enum Key: String, CodingKey { case total, recording, stopped, waiting, unread, rows }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    total = try container.decode(Int.self, forKey: .total)
    recording = try container.decode(Int.self, forKey: .recording)
    stopped = container.optionalToken(.stopped)
    waiting = container.optionalToken(.waiting)
    unread = container.optionalToken(.unread)
    rows = container.lossyList(.rows)
  }
}

public struct SystemStorageClass: Equatable, Sendable, Decodable {
  public let name: String
  public let state: SystemState
  public let usedPercent: Double?
  public let usedBytes: Double?
  public let totalBytes: Double?
  /// How many of its storages could not be read: the figures are without them.
  public let unread: Int?

  private enum Key: String, CodingKey { case name, state, usedPercent, usedBytes, totalBytes, unread }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    name = try container.decode(String.self, forKey: .name)
    state = container.token(.state, SystemState.unknown)
    usedPercent = container.optionalToken(.usedPercent)
    usedBytes = container.optionalToken(.usedBytes)
    totalBytes = container.optionalToken(.totalBytes)
    unread = container.optionalToken(.unread)
  }
}

public struct SystemStorage: Equatable, Sendable, Decodable {
  public let classes: [SystemStorageClass]
  public let usedPercent: Double?
  public let freeBytes: Double?
  public let estimatedDays: Double?
  /// The class the figures belong to.
  public let fullest: SystemStorageClass?
  public var state: SystemState { fullest?.state ?? .unknown }
  /// Not read in any of the classes.
  public var unread: Int { classes.compactMap(\.unread).reduce(0, +) }

  private enum Key: String, CodingKey { case classes, `class`, usedPercent, freeBytes, estimatedDays }
  private struct Tagged: Decodable {
    let `class`: String
    let value: SystemStorageClass

    private enum Key: String, CodingKey { case `class` }

    init(from decoder: Decoder) throws {
      `class` = try decoder.container(keyedBy: Key.self).decode(String.self, forKey: .class)
      value = try SystemStorageClass(from: decoder)
    }
  }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    classes = container.lossyList(.classes)
    usedPercent = container.optionalToken(.usedPercent)
    freeBytes = container.optionalToken(.freeBytes)
    estimatedDays = container.optionalToken(.estimatedDays)
    let named: String? = container.optionalToken(.class)
    let tagged: [Tagged] = container.lossyList(.classes)
    fullest = tagged.first { $0.class == named }?.value
  }
}

public struct SystemRecordings: Equatable, Sendable, Decodable {
  public let checkedAt: Date
  public let freshUntil: Date
  public let cameras: SystemRead<SystemCameras>
  public let storage: SystemRead<SystemStorage>

  private enum Key: String, CodingKey { case cameras, storage }

  public init(from decoder: Decoder) throws {
    let stamp = try SystemStamp(from: decoder)
    checkedAt = stamp.checkedAt
    freshUntil = stamp.freshUntil
    let container = try decoder.container(keyedBy: Key.self)
    cameras = container.token(.cameras, .unread)
    storage = container.token(.storage, .unread)
  }
}

// MARK: Any answer

public enum SystemAnswer: Equatable, Sendable {
  case attention(SystemAttention)
  case summary(SystemSummary)
  case cluster(SystemCluster)
  case recordings(SystemRecordings)

  public var checkedAt: Date {
    switch self {
    case .attention(let answer): return answer.checkedAt
    case .summary(let answer): return answer.checkedAt
    case .cluster(let answer): return answer.checkedAt
    case .recordings(let answer): return answer.checkedAt
    }
  }

  public var freshUntil: Date {
    switch self {
    case .attention(let answer): return answer.freshUntil
    case .summary(let answer): return answer.freshUntil
    case .cluster(let answer): return answer.freshUntil
    case .recordings(let answer): return answer.freshUntil
    }
  }

  /// Rows the hub left out because of the limit that was asked.
  public var isCut: Bool {
    switch self {
    case .attention(let answer): return answer.families.values.contains { ($0.value).map { $0.rows.count < $0.total } ?? false }
    case .recordings(let answer): return answer.cameras.value.map { $0.rows.count < $0.total } ?? false
    case .summary, .cluster: return false
    }
  }
}
