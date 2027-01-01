import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// "Values shown" of the Devices widgets (planning#1640): the person ticks, per picked device, which of the values the hub
// offers for it (`deviceTiles.getOwnTileChoiceOptions`) a cell leads with. Nothing here knows a device kind or a value: the
// keys and their labels are the hub's, kept as they came and handed back as the caller's own choice on every read and run
// (`choices` of `getTiles` / `getDeviceDesigns`, `choice` of `run`). The hub stores nothing.

/// One ticked entry: a picked device and the value key the hub offered for it, or no key for "Automatic". Its id is the pick's
/// id, a separator no slot or key holds, and the key (empty for Automatic), so an entry names its own hub as a pick does.
/// An entry of a picked CONTAINER may be of another of its children: the child's id follows the key after a second separator,
/// and the key is one the hub offered for that child. An id written before children has no third part and reads as it did.
public struct DeviceValuePick: Equatable, Hashable, Sendable {
  static let separator: Character = "\u{1F}"

  public let pick: DevicePick
  public let valueKey: String?
  /// Another child of the picked container, whose cell this entry asks for; nil for the picked device itself.
  public let childId: Int?

  public init(pick: DevicePick, valueKey: String?, childId: Int? = nil) {
    self.pick = pick
    self.valueKey = valueKey.flatMap { $0.isEmpty ? nil : $0 }
    self.childId = childId.flatMap { $0 == pick.deviceId ? nil : $0 }
  }

  public var id: String { "\(pick.id)\(Self.separator)\(valueKey ?? "")" + (childId.map { "\(Self.separator)\($0)" } ?? "") }

  /// The device the cell draws and sends its commands to: the child, else the picked device. Same hub as the pick.
  public var cell: DevicePick { childId.map { DevicePick(slot: pick.slot, deviceId: $0) } ?? pick }

  /// nil for a string that is not an entry (a bare device pick included), and for a child that is not a device id.
  public init?(id: String) {
    guard let cut = id.firstIndex(of: Self.separator), let pick = DevicePick(id: String(id[id.startIndex..<cut])) else { return nil }
    let parts = id[id.index(after: cut)...].split(separator: Self.separator, omittingEmptySubsequences: false)
    switch parts.count {
    case 1: self.init(pick: pick, valueKey: String(parts[0]))
    case 2:
      guard let child = Int(parts[1]), child >= 0 else { return nil }
      self.init(pick: pick, valueKey: String(parts[0]), childId: child)
    default: return nil
    }
  }
}

/// One cell a Devices widget asks for: a picked device under one value (nil: the automatic one).
public struct DeviceCellAsk: Equatable, Sendable {
  public let pick: String
  public let valueKey: String?
  /// The hub's name of the value, when the widget knows it; never of an automatic cell.
  public let label: String?

  public init(pick: String, valueKey: String?, label: String? = nil) {
    self.pick = pick
    self.valueKey = valueKey
    self.label = valueKey == nil ? nil : label.flatMap { $0.isEmpty ? nil : $0 }
  }
}

public struct DeviceValueCellPlan: Equatable, Sendable {
  public let cells: [DeviceCellAsk]
  /// Ticked entries that draw nothing: their device is no longer among the picked ones, or the string is no entry.
  public let orphaned: Int
}

public enum DeviceValueCells {
  /// The cells in the order of the DEVICES; a device's own entries in the order ticked, each once. A container whose only entries
  /// are of its other children draws those children and no cell of its own. A device with no entry is one
  /// automatic cell, so a widget configured before the setting existed draws what it drew. `labels` is the hub's name of a
  /// ticked value, by entry id.
  public static func cells(picks: [String], values: [String], labels: [String: String] = [:]) -> DeviceValueCellPlan {
    let entries = values.compactMap(DeviceValuePick.init(id:))
    let picked = Set(picks)
    var used = 0
    let cells = picks.flatMap { pick -> [DeviceCellAsk] in
      var seen = Set<DeviceValuePick>()
      let own = entries.filter { $0.pick.id == pick && seen.insert($0).inserted }
      used += entries.filter { $0.pick.id == pick }.count
      // An entry of another child of a picked container asks for that child (`cell`), as if the child were picked directly.
      return own.isEmpty
        ? [DeviceCellAsk(pick: pick, valueKey: nil)] : own.map { DeviceCellAsk(pick: $0.cell.id, valueKey: $0.valueKey, label: labels[$0.id]) }
    }
    let known = entries.filter { picked.contains($0.pick.id) }.count
    return DeviceValueCellPlan(cells: cells, orphaned: values.count - min(known, used))
  }

  /// The cells as reads in which no device is twice (the hub takes one choice per device in a call): the indices of each round,
  /// a cell in the first round that does not hold its device yet. A widget with no repeated device is one round, as before.
  static func rounds(_ cells: [DeviceCellAsk]) -> [[Int]] {
    var rounds: [(indices: [Int], picks: Set<String>)] = []
    for (index, cell) in cells.enumerated() {
      if let at = rounds.firstIndex(where: { !$0.picks.contains(cell.pick) }) {
        rounds[at].indices.append(index)
        rounds[at].picks.insert(cell.pick)
      } else {
        rounds.append(([index], [cell.pick]))
      }
    }
    return rounds.map(\.indices)
  }
}

/// What the hub offers for one device: each value's key, its translated label and what it reads now.
public struct DeviceValueOptions: Equatable, Sendable {
  public struct Value: Equatable, Sendable {
    public let key: String
    public let label: String
    public let display: String?
  }

  public let deviceId: Int
  public let values: [Value]
  /// The label of the value the automatic rules pick now; nil when they pick none.
  public let automatic: String?

  public func label(of key: String) -> String? { values.first { $0.key == key }?.label }
}

/// One row of a device's section in "Values shown".
public struct DeviceValueRow: Equatable, Sendable {
  public let entry: DeviceValuePick
  /// What the row reads; nil for Automatic.
  public let title: String?
  /// The hub's own name of the value, which a cell may be named after; nil for Automatic.
  public let hubLabel: String?
  /// What the value reads now (Automatic: the value the rules pick now).
  public let now: String?
}

public enum DeviceValueSection {
  /// Another child of a picked container, with what the hub offers for it (nil: unread).
  public struct Child: Equatable, Sendable {
    public let id: Int
    public let name: String
    public let options: DeviceValueOptions?

    public init(id: Int, name: String, options: DeviceValueOptions?) {
      self.id = id
      self.name = name
      self.options = options
    }
  }

  /// The children of `deviceId` the hub lists besides the one it stands for, in the hub's order; none for a device that is no
  /// container (a child picked directly included: it has its own section).
  public static func otherChildren(of deviceId: Int, containers: [WatchContainer]) -> [Int] {
    guard let container = WatchContainers.container(deviceId, in: containers) else { return [] }
    var seen: Set<Int> = [deviceId]
    if let primary = container.primaryChildId { seen.insert(primary) }
    return container.childIds.filter { seen.insert($0).inserted }
  }

  /// "Child · value", the way a row of another child reads.
  public static func title(child: String, value: String) -> String { "\(child) · \(value)" }

  /// The section of one picked device: Automatic, then the values the hub offers for it (a container answers with those of the
  /// child it stands for), then one row per value of each other child.
  public static func rows(pick: DevicePick, own: DeviceValueOptions?, others: [Child]) -> [DeviceValueRow] {
    let automatic = DeviceValueRow(entry: DeviceValuePick(pick: pick, valueKey: nil), title: nil, hubLabel: nil, now: own?.automatic)
    let primary = (own?.values ?? []).map {
      DeviceValueRow(entry: DeviceValuePick(pick: pick, valueKey: $0.key), title: $0.label, hubLabel: $0.label, now: $0.display)
    }
    let children = others.flatMap { child in
      (child.options?.values ?? []).map {
        DeviceValueRow(
          entry: DeviceValuePick(pick: pick, valueKey: $0.key, childId: child.id), title: title(child: child.name, value: $0.label),
          hubLabel: $0.label, now: $0.display)
      }
    }
    return [automatic] + primary + children
  }
}

public enum DeviceValueOptionsWire {
  /// The containers the hub lists (`listSections`); nil when it could not be read, with the reason on the record.
  public static func containers(credentials: ApiCredentials?, http: HTTPSending, log: PushKitLog?) async -> [WatchContainer]? {
    guard let credentials, !credentials.isExpired(at: Date()) else {
      log?.warning("values shown containers unread", ["reason": "no-credential"])
      return nil
    }
    guard let request = WatchTilesWire.sectionsRequest(hub: credentials.endpoint, token: credentials.token),
      let response = try? await http.exchange(request)
    else {
      log?.warning("values shown containers unread", ["reason": "transport"])
      return nil
    }
    guard case .sections(let sections) = WatchTilesWire.decodeSections(status: response.status, data: response.body) else {
      log?.warning("values shown containers unread", ["reason": "status-\(response.status)"])
      return nil
    }
    return sections.containers
  }

  public static func request(hub: URL, token: String, deviceId: Int, locale: String, timeout: TimeInterval = 10) -> URLRequest? {
    guard deviceId >= 0 else { return nil }
    return WatchTilesWire.query(
      hub: hub, token: token, procedure: "getOwnTileChoiceOptions", input: ["deviceId": deviceId, "locale": locale], timeout: timeout)
  }

  /// nil for a refused status, a device the caller may not see (the hub answers null) and a body of another shape. A value with
  /// no key or no label is not offered: it could not be named or sent back.
  public static func decode(status: Int, data: Data) -> DeviceValueOptions? {
    guard (200..<300).contains(status), let root = WatchTilesWire.payload(data), let deviceId = WatchTilesWire.int(root["deviceId"])
    else { return nil }
    let values: [DeviceValueOptions.Value] = ((root["values"] as? [Any]) ?? []).compactMap { raw in
      guard let entry = raw as? [String: Any], let key = entry["key"] as? String, !key.isEmpty,
        let label = WatchTilesWire.text(entry["label"]), !label.isEmpty
      else { return nil }
      return DeviceValueOptions.Value(key: key, label: label, display: WatchTilesWire.text(entry["display"]))
    }
    let automatic = ((root["automatic"] as? [String: Any])?["value"] as? [String: Any]).flatMap { WatchTilesWire.text($0["label"]) }
    return DeviceValueOptions(deviceId: deviceId, values: values, automatic: automatic)
  }

  /// One device's options; nil with the reason on the record (a status or a failure kind, never an id or a name).
  public static func read(
    credentials: ApiCredentials?, deviceId: Int, http: HTTPSending, languages: [String] = Locale.preferredLanguages, log: PushKitLog?
  ) async -> DeviceValueOptions? {
    guard let credentials, !credentials.isExpired(at: Date()) else {
      log?.warning("values shown options unread", ["reason": "no-credential"])
      return nil
    }
    guard
      let request = request(
        hub: credentials.endpoint, token: credentials.token, deviceId: deviceId, locale: WatchTilesWire.locale(preferredLanguages: languages)),
      let response = try? await http.exchange(request)
    else {
      log?.warning("values shown options unread", ["reason": "transport"])
      return nil
    }
    let options = decode(status: response.status, data: response.body)
    if options == nil {
      log?.warning("values shown options unread", ["reason": (200..<300).contains(response.status) ? "none" : "status-\(response.status)"])
    }
    return options
  }
}
