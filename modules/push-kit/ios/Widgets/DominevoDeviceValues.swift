import AppIntents
import WidgetKit

/// "Values shown" of the Devices widgets (planning#1640): one row of the Edit Widget sheet whose list has a section per picked
/// device, each with Automatic and the values the hub offers for that device (`getOwnTileChoiceOptions`). A key and its label
/// are the hub's; nothing here names a value. What is ticked is sent back as the person's own choice on every read and run.
/// A picked container's section goes on with its other children, "Child · value": such an entry draws the child's own cell.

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

  init(row: DeviceValueRow, device: String?) {
    id = row.entry.id
    label = row.title
    hubLabel = row.hubLabel
    self.device = device
    now = row.now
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

  /// The containers of a hub, read once per window; a hub that cannot be read has none to offer (a container's section is then
  /// the primary child's values only, as before).
  static func containers(slot: String, trace: String) async -> [WatchContainer] {
    let now = Date()
    if let held = memo.containers(slot, now: now) { return held }
    let credentials = DevicePicker.askingCredentials(slot: slot, trace: trace)
    let found = await HubLookup.bounded(HubLookup.bound) {
      await DeviceValueOptionsWire.containers(credentials: credentials, http: URLSessionHTTP(), log: DesignHub.log)
    } ?? nil
    memo.remember(containers: found ?? [], slot: slot, until: now.addingTimeInterval(found == nil ? HubLookup.retryWindow : keep))
    return found ?? []
  }

  /// The names of devices of one hub, from the list the device picker holds (read for the ones it does not know).
  static func names(of ids: [Int], slot: String, trace: String) async -> [Int: String] {
    guard !ids.isEmpty else { return [:] }
    let known = await DevicePickerCatalog.resolve(
      picked: ids.map { DevicePick(slot: slot, deviceId: $0).id }, credentials: DevicePicker.askingCredentials(slot: slot, trace: trace),
      slot: slot, http: URLSessionHTTP(), cache: DevicePickerStore.appGroup(), log: DesignHub.log, memo: DevicePicker.memo)
    return Dictionary(known.map { ($0.key.deviceId, $0.value.name) }, uniquingKeysWith: { first, _ in first })
  }

  /// The other children of a picked container with what the hub offers for each, read together.
  static func others(of pick: DevicePick, trace: String) async -> [DeviceValueSection.Child] {
    let ids = DeviceValueSection.otherChildren(of: pick.deviceId, containers: await containers(slot: pick.slot, trace: trace))
    guard !ids.isEmpty else { return [] }
    let names = await names(of: ids, slot: pick.slot, trace: trace)
    let read = await withTaskGroup(of: (Int, DeviceValueOptions?).self) { group -> [Int: DeviceValueOptions] in
      for id in ids {
        group.addTask { (id, await options(of: DevicePick(slot: pick.slot, deviceId: id), trace: trace)) }
      }
      var found: [Int: DeviceValueOptions] = [:]
      for await (id, options) in group { found[id] = options }
      return found
    }
    return ids.map { id in
      DeviceValueSection.Child(id: id, name: names[id] ?? DevicePick.fallbackName(id: DevicePick(slot: pick.slot, deviceId: id).id), options: read[id])
    }
  }

  /// The entries of one device (`DeviceValueSection.rows`).
  static func entities(of pick: DevicePick, name: String?, trace: String) async -> [DeviceValueEntity] {
    async let own = options(of: pick, trace: trace)
    async let others = others(of: pick, trace: trace)
    return DeviceValueSection.rows(pick: pick, own: await own, others: await others).map { DeviceValueEntity(row: $0, device: name) }
  }
}

final class DeviceValueMemo: @unchecked Sendable {
  struct Held {
    let options: DeviceValueOptions?
    let until: Date
  }

  private let lock = NSLock()
  private var held: [DevicePick: Held] = [:]
  private var containers: [String: (list: [WatchContainer], until: Date)] = [:]

  func containers(_ slot: String, now: Date) -> [WatchContainer]? {
    lock.lock()
    defer { lock.unlock() }
    guard let found = containers[slot], now < found.until else { return nil }
    return found.list
  }

  func remember(containers list: [WatchContainer], slot: String, until: Date) {
    lock.lock()
    containers[slot] = (list, until)
    lock.unlock()
  }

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

  /// Asked before every timeline of a configured widget. Each entry is named from the options of its device (for an entry of
  /// a container's other child: of that child); a key the device no longer offers is logged (the hub then draws the automatic
  /// value) and keeps its id.
  func entities(for identifiers: [String]) async throws -> [DeviceValueEntity] {
    var stale = 0
    var found: [DeviceValueEntity] = []
    // The devices are asked together: one after the other, a hub that does not answer would be waited for once per device
    // before the timeline could start. What each answered is then in the memo the loop below reads.
    let asked = Set(identifiers.compactMap { DeviceValuePick(id: $0)?.cell })
    await withTaskGroup(of: Void.self) { group in
      for pick in asked { group.addTask { _ = await DeviceValueCatalog.options(of: pick, trace: "values shown lookup") } }
    }
    for id in identifiers {
      guard let entry = DeviceValuePick(id: id) else {
        found.append(DeviceValueEntity(id: id))
        continue
      }
      let options = await DeviceValueCatalog.options(of: entry.cell, trace: "values shown lookup")
      guard let key = entry.valueKey else {
        found.append(DeviceValueEntity(row: DeviceValueRow(entry: entry, title: nil, hubLabel: nil, now: options?.automatic), device: nil))
        continue
      }
      guard let label = options?.label(of: key) else {
        if options != nil { stale += 1 }
        found.append(DeviceValueEntity(id: id))
        continue
      }
      var title = label
      if let child = entry.childId {
        let name = await DeviceValueCatalog.names(of: [child], slot: entry.pick.slot, trace: "values shown lookup")[child]
        title = DeviceValueSection.title(child: name ?? DevicePick.fallbackName(id: entry.cell.id), value: label)
      }
      found.append(DeviceValueEntity(row: DeviceValueRow(entry: entry, title: title, hubLabel: label, now: nil), device: nil))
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
