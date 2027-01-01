import AppIntents
import WidgetKit

/// "Values shown" of the Devices widgets (planning#1640): one row of the Edit Widget sheet whose list has a section per picked
/// device, each with Automatic and the values the hub offers for that device (`getOwnTileChoiceOptions`). A key and its label
/// are the hub's; nothing here names a value. What is ticked is sent back as the person's own choice on every read and run.

/// One entry of the list. Its id is `DeviceValuePick.id`: the picked device (with its hub) and the hub's value key.
struct DeviceValueEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Value"
  static var defaultQuery = DeviceValueQuery()

  let id: String
  /// The hub's label of the value; nil for Automatic and for an entry no list names.
  let label: String?
  /// The device it belongs to, shown where the sheet draws no section title.
  let device: String?
  /// What the value reads now (for Automatic: the value the rules pick now).
  let now: String?
  /// The hub's own name of the value, which a cell may be named after; nil for Automatic and where `label` is only the key.
  let hubLabel: String?

  var displayRepresentation: DisplayRepresentation {
    let detail = [device, now].compactMap { $0 }.joined(separator: " · ")
    let subtitle: LocalizedStringResource? = detail.isEmpty ? nil : "\(detail)"
    guard let label else { return DisplayRepresentation(title: "Automatic", subtitle: subtitle) }
    return DisplayRepresentation(title: "\(label)", subtitle: subtitle)
  }

  init(entry: DeviceValuePick, label: String?, device: String?, now: String?) {
    id = entry.id
    self.label = label
    hubLabel = label
    self.device = device
    self.now = now
  }

  /// An entry no list names keeps its id and shows its key, so a configuration is never silently emptied.
  init(id: String) {
    self.id = id
    label = DeviceValuePick(id: id).map { $0.valueKey } ?? id
    hubLabel = nil
    device = nil
    now = nil
  }
}

/// The options of the picked devices, read from the hub of the pick. A process keeps what it read for a short while: the sheet
/// asks again on every opening, and a lookup before a timeline must not read the hub each time.
enum DeviceValueCatalog {
  static let memo = DeviceValueMemo()
  static let keep: TimeInterval = 10 * 60

  static func options(of pick: DevicePick, trace: String) async -> DeviceValueOptions? {
    let now = Date()
    if let held = memo.held(pick, now: now) { return held.options }
    let credentials = DevicePicker.askingCredentials(slot: pick.slot, trace: trace)
    let options = await HubLookup.bounded(HubLookup.bound) {
      await DeviceValueOptionsWire.read(credentials: credentials, deviceId: pick.deviceId, http: URLSessionHTTP(), log: DesignHub.log)
    } ?? nil
    memo.remember(pick, options, until: now.addingTimeInterval(options == nil ? HubLookup.retryWindow : keep))
    return options
  }

  /// The entries of one device: Automatic first, then the hub's values in its order.
  static func entities(of pick: DevicePick, name: String?, trace: String) async -> [DeviceValueEntity] {
    let options = await options(of: pick, trace: trace)
    let automatic = DeviceValueEntity(entry: DeviceValuePick(pick: pick, valueKey: nil), label: nil, device: name, now: options?.automatic)
    return [automatic]
      + (options?.values ?? []).map {
        DeviceValueEntity(entry: DeviceValuePick(pick: pick, valueKey: $0.key), label: $0.label, device: name, now: $0.display)
      }
  }
}

final class DeviceValueMemo: @unchecked Sendable {
  struct Held {
    let options: DeviceValueOptions?
    let until: Date
  }

  private let lock = NSLock()
  private var held: [DevicePick: Held] = [:]

  func held(_ pick: DevicePick, now: Date) -> Held? {
    lock.lock()
    defer { lock.unlock() }
    guard let found = held[pick], now < found.until else { return nil }
    return found
  }

  func remember(_ pick: DevicePick, _ options: DeviceValueOptions?, until: Date) {
    lock.lock()
    held[pick] = Held(options: options, until: until)
    lock.unlock()
  }
}

struct DeviceValueQuery: EntityQuery {
  /// The devices picked on the widget being configured: the list has one section for each.
  @IntentParameterDependency<DevicesWidgetIntent>(\.$devices) var grid
  @IntentParameterDependency<DevicesListWidgetIntent>(\.$devices) var list
  @IntentParameterDependency<DeviceWidgetIntent>(\.$device) var single

  private var devices: [DeviceEntity] { grid?.devices ?? list?.devices ?? single.map { [$0.device] } ?? [] }

  /// Asked before every timeline of a configured widget. Each entry is named from the options of its device; a key the device
  /// no longer offers is logged (the hub then draws the automatic value) and keeps its id.
  func entities(for identifiers: [String]) async throws -> [DeviceValueEntity] {
    var stale = 0
    var found: [DeviceValueEntity] = []
    for id in identifiers {
      guard let entry = DeviceValuePick(id: id) else {
        found.append(DeviceValueEntity(id: id))
        continue
      }
      let options = await DeviceValueCatalog.options(of: entry.pick, trace: "values shown lookup")
      guard let key = entry.valueKey else {
        found.append(DeviceValueEntity(entry: entry, label: nil, device: nil, now: options?.automatic))
        continue
      }
      if let options, options.label(of: key) == nil { stale += 1 }
      found.append(options?.label(of: key).map { DeviceValueEntity(entry: entry, label: $0, device: nil, now: nil) } ?? DeviceValueEntity(id: id))
    }
    if stale > 0 {
      DesignHub.log.warning("values shown stale key", ["entries": identifiers.count, "stale": stale])
      DesignHub.log.flush()
    }
    return found
  }

  func suggestedEntities() async throws -> IntentItemCollection<DeviceValueEntity> {
    var sections: [IntentItemSection<DeviceValueEntity>] = []
    for device in devices {
      guard let pick = DevicePick(id: device.id) else { continue }
      let entries = await DeviceValueCatalog.entities(of: pick, name: device.name, trace: "values shown")
      sections.append(IntentItemSection("\(device.name)", items: entries.map { IntentItem($0) }))
    }
    DesignHub.log.info("values shown offered", ["devices": devices.count, "sections": sections.count])
    DesignHub.log.flush()
    return IntentItemCollection(sections: sections)
  }
}
