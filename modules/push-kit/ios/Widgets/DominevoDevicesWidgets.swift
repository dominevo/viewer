import AppIntents
import SwiftUI
import WidgetKit

/// The three Devices widgets (planning#1399, phase 3): Device (one device), Devices grid and Devices list. Each is a
/// preset of the widget engine (`WidgetDevicesPresets`): the configuration below only picks the preset's options, the
/// same interpreter that draws every design draws them, and a tap on a device runs through the command intents of
/// `DominevoDevicesWidget.swift`. Intent titles are build-time literals, translated through this extension's
/// Localizable.strings (the push-kit plugin writes them from the locale catalogs; a spec checks every literal is in
/// the table). The accent and background are the calendar's own options.

// MARK: Configuration

enum DevicesDensityOption: String, AppEnum {
  case compact, extended

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Density"
  static let caseDisplayRepresentations: [DevicesDensityOption: DisplayRepresentation] = [
    .compact: "Compact", .extended: "Extended",
  ]

  var value: DevicesDensity { self == .compact ? .compact : .extended }
}

/// A picked device. Its id is `<slot>:<deviceId>` (`DevicePick`): the id names the hub it was picked on, so a widget
/// configured on one hub never reads or runs that id on another.
struct DeviceEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Device"
  static var defaultQuery = DeviceQuery()

  let id: String
  let name: String
  /// The catalogue icon as PNG, from the picker's list; a pick looked up by id alone has none.
  let iconPNG: Data?

  var displayRepresentation: DisplayRepresentation {
    guard let iconPNG else { return DisplayRepresentation(title: "\(name)") }
    return DisplayRepresentation(title: "\(name)", image: .init(data: iconPNG, isTemplate: true))
  }

  init(pick: DevicePick, name: String, iconPNG: Data? = nil) {
    id = pick.id
    self.name = name
    self.iconPNG = iconPNG
  }

  /// A pick no list knows keeps its id and shows only that, so a configuration is never silently emptied.
  init(id: String) {
    self.id = id
    name = DevicePick.fallbackName(id: id)
    iconPNG = nil
  }
}

/// A container the picker can narrow to (planning#1419c); its id is a `DevicePick` of the container's device id.
struct ContainerEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Container"
  static var defaultQuery = ContainerQuery()

  let id: String
  let name: String
  let iconPNG: Data?

  var displayRepresentation: DisplayRepresentation {
    guard let iconPNG else { return DisplayRepresentation(title: "\(name)") }
    return DisplayRepresentation(title: "\(name)", image: .init(data: iconPNG, isTemplate: true))
  }

  init(pick: DevicePick, name: String, iconPNG: Data? = nil) {
    id = pick.id
    self.name = name
    self.iconPNG = iconPNG
  }

  /// A container no list knows keeps its id, so a configuration is never silently emptied.
  init(id: String) {
    self.id = id
    name = DevicePick.fallbackName(id: id)
    iconPNG = nil
  }
}

struct ContainerQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [ContainerEntity] {
    let known = await DevicePicker.containers()
    return identifiers.map { id in known.first { $0.id == id } ?? ContainerEntity(id: id) }
  }

  func suggestedEntities() async throws -> [ContainerEntity] {
    await DevicePicker.containers()
  }
}

/// The devices the picker offers: the hub's (read first), else the last list it gave for THIS hub, else none; each way
/// logs a reason.
enum DevicePicker {
  /// The slot the widget reads under (the signed-in one, else the one the app stamped) and the credential for it.
  static func context(trace: String) -> (access: DesignHub.Access?, slot: String?) {
    let preferred = WidgetDesignStore.appGroup()?.load().slot
    let access = DesignHub.access(preferredSlot: preferred, trace: trace)
    return (access, access?.slot ?? preferred)
  }

  /// The offered entries as sections (a container with its children; the rest on their own), and the slot they belong to.
  /// What this extension process last listed: a keystroke in the search filters it and never reads the hub.
  static let memo = DevicePickerMemo()

  static func groups(in container: ContainerEntity? = nil, policy: DevicePickerPolicy = .refresh) async -> [(title: String?, devices: [DeviceEntity])] {
    let (access, slot) = context(trace: "device picker")
    guard let slot else {
      DesignHub.log.warning("device picker no slot", [:])
      DesignHub.log.flush()
      return []
    }
    let entries = await DevicePickerCatalog.entries(
      credentials: access?.credentials, slot: slot, http: URLSessionHTTP(), cache: DevicePickerStore.appGroup(), log: DesignHub.log,
      policy: policy, memo: memo)
    let containerId = container.flatMap { DevicePick(id: $0.id) }.flatMap { $0.slot == slot ? $0.deviceId : nil }
    return DevicePickerCatalog.groups(DevicePickerCatalog.entries(entries, in: containerId)).map { group in
      (group.title, group.entries.map { DeviceEntity(pick: DevicePick(slot: slot, deviceId: $0.id), name: $0.name, iconPNG: DevicePickerIcon.png(key: $0.icon, log: DesignHub.log)) })
    }
  }

  /// The containers that have children, with their catalogue icon, under the slot the widget reads under.
  static func containers() async -> [ContainerEntity] {
    let (access, slot) = context(trace: "container picker")
    guard let slot else { return [] }
    let entries = await DevicePickerCatalog.entries(
      credentials: access?.credentials, slot: slot, http: URLSessionHTTP(), cache: DevicePickerStore.appGroup(), log: DesignHub.log,
      memo: memo)
    return DevicePickerCatalog.containers(entries).map {
      ContainerEntity(pick: DevicePick(slot: slot, deviceId: $0.id), name: $0.name, iconPNG: DevicePickerIcon.png(key: $0.icon, log: DesignHub.log))
    }
  }

  /// `container` only narrows what is offered: a pick already made is resolved by id and stays whatever the filter says.
  static func collection(
    in container: ContainerEntity?, policy: DevicePickerPolicy, where keep: (DeviceEntity) -> Bool
  ) async -> IntentItemCollection<DeviceEntity> {
    let sections = await groups(in: container, policy: policy).compactMap { group -> IntentItemSection<DeviceEntity>? in
      let items = group.devices.filter(keep).map { IntentItem($0) }
      guard !items.isEmpty else { return nil }
      guard let title = group.title else { return IntentItemSection(items: items) }
      return IntentItemSection(LocalizedStringResource(stringLiteral: title), items: items)
    }
    return IntentItemCollection(sections: sections)
  }
}

struct DeviceQuery: EntityQuery, EntityStringQuery {
  /// The container the widget being configured narrows to: the Device widget's and the Devices widgets' own.
  @IntentParameterDependency<DeviceWidgetIntent>(\.$container) var single
  @IntentParameterDependency<DevicesWidgetIntent>(\.$container) var multiple

  private var container: ContainerEntity? { single?.container ?? multiple?.container }

  /// Every picked id comes back, named when a list of its hub knows it and by its id otherwise.
  func entities(for identifiers: [String]) async throws -> [DeviceEntity] {
    let (access, slot) = DevicePicker.context(trace: "device picker lookup")
    let names = await DevicePickerCatalog.resolve(
      picked: identifiers, credentials: access?.credentials, slot: slot, http: URLSessionHTTP(),
      cache: DevicePickerStore.appGroup(), log: DesignHub.log, memo: DevicePicker.memo)
    return identifiers.map { id in
      guard let pick = DevicePick(id: id), let name = names[pick] else { return DeviceEntity(id: id) }
      return DeviceEntity(pick: pick, name: name)
    }
  }

  /// The search matches the whole name, so a container's name finds its children and a child's name finds it. It filters
  /// the list already at hand and never reads the hub: it runs on every keystroke.
  func entities(matching string: String) async throws -> IntentItemCollection<DeviceEntity> {
    await DevicePicker.collection(in: container, policy: .search) { $0.name.localizedCaseInsensitiveContains(string) }
  }

  /// One section per container, listing its children; the devices that group nothing sit in their own section.
  func suggestedEntities() async throws -> IntentItemCollection<DeviceEntity> {
    await DevicePicker.collection(in: container, policy: .refresh) { _ in true }
  }
}

struct DevicesWidgetIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Devices widget"

  @Parameter(title: "Title", default: "") var name: String
  @Parameter(title: "Filter by container", description: "Only narrows the device list offered below; it does not change what the widget shows.")
  var container: ContainerEntity?
  @Parameter(title: "Devices") var devices: [DeviceEntity]?
  @Parameter(title: "Density", default: .extended) var density: DevicesDensityOption
  @Parameter(title: "Accent", default: .dominevo) var accent: CalendarAccentOption
  @Parameter(title: "Background", default: .system) var background: CalendarBackgroundOption

  static var parameterSummary: some ParameterSummary {
    Summary {
      \.$name
      \.$container
      \.$devices
      \.$density
      \.$accent
      \.$background
    }
  }

  init() {}
}

struct DeviceWidgetIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Device widget"

  @Parameter(title: "Filter by container", description: "Only narrows the device list offered below; it does not change what the widget shows.")
  var container: ContainerEntity?
  @Parameter(title: "Device") var device: DeviceEntity?
  @Parameter(title: "Accent", default: .dominevo) var accent: CalendarAccentOption
  @Parameter(title: "Background", default: .system) var background: CalendarBackgroundOption

  init() {}
}

// MARK: Timeline

extension DevicesWidgetKind {
  /// The `WidgetCenter` kind of the widget that shows this one.
  var widgetKind: String {
    switch self {
    case .single: DominevoDeviceWidget.kind
    case .grid: DominevoDevicesGridWidget.kind
    case .list: DominevoDevicesListWidget.kind
    }
  }
}

enum DevicesTimeline {
  /// Reads the tiles the picks name and builds the one entry. Only the picks of the signed-in hub are read (a pick of
  /// another hub is refused and logged, nothing is asked of the hub for it) and every command is stamped with that hub.
  /// An empty list is said in words: "pick devices" when nothing is picked, "unavailable" when none could be shown;
  /// both are logged (counts only).
  static func build(
    kind: DevicesWidgetKind, title: String, picks: [String], density: DevicesDensity, accent: CalendarTint,
    background: CalendarTint?, family: WidgetFamily
  ) async -> Timeline<DesignEntry> {
    let now = Date()
    let sizeClass = DesignTimeline.sizeClass(family)
    // The app builds the value catalogue only for the devices the installed widgets show.
    DeviceWidgetPicksStore.appGroup()?.record(kind: kind.widgetKind, picks: picks, now: now)
    var shown: [Int] = []
    var tiles: [WatchTile] = []
    var slot: String?
    var valueSource = HubWidgetValueSource(credentials: nil)
    if picks.isEmpty {
      DesignHub.log.info("devices widget nothing picked", ["kind": kind.rawValue])
    } else {
      let access = DesignHub.access(preferredSlot: WidgetDesignStore.appGroup()?.load().slot)
      if access == nil { DesignHub.log.warning("devices widget no credential", ["kind": kind.rawValue]) }
      slot = access?.slot
      valueSource = HubWidgetValueSource(credentials: access?.credentials)
      let read = await DevicesTilesRead.read(
        picks: picks, signedInSlot: slot, source: HubWidgetTilesSource(credentials: access?.credentials), log: DesignHub.log)
      shown = read.deviceIds
      tiles = read.tiles
      if tiles.count < shown.count {
        DesignHub.log.warning("devices widget tiles missing", ["kind": kind.rawValue, "picked": shown.count, "read": tiles.count])
      }
    }
    // Every composite device carries its values (planning#1418), read like the engine's `value` node reads one. A device
    // with one value, or no catalogue, keeps the tile; none composite draws the layouts as they were.
    let plain = WidgetDevicesOptions(title: title, deviceIds: shown, density: density, accent: accent, background: background)
    var valueRows: [Int: [DeviceValueRow]] = [:]
    if !tiles.isEmpty {
      valueRows = await DeviceValueRows.collect(
        deviceIds: shown, kind: kind, size: sizeClass, options: plain, slot: slot,
        catalog: DeviceValueCatalogStore.appGroup()?.load() ?? DeviceValueCatalogFile(),
        source: valueSource, log: DesignHub.log)
    }
    let options = WidgetDevicesOptions(
      title: title, deviceIds: shown, density: density, accent: accent, background: background, compositeValues: !valueRows.isEmpty)
    let design = WidgetDevicesPresets.design(kind: kind, options: options)
    var data = WidgetData()
    if let source = design.sources.first {
      data = data.with(tilesFor: source, tiles: tiles, now: now, density: density, slot: slot, valueRows: valueRows,
        allControls: kind == .single && sizeClass == .large)
    }
    data = data.with(devicesHint: picks.isEmpty ? WidgetText.devicesPick() : WidgetText.devicesUnavailable())
    DesignHub.log.flush()
    data.backdrop = background?.role
    let entry = DesignEntry(date: now, design: design, data: data, sizeClass: sizeClass)
    return Timeline(entries: [entry], policy: .after(now.addingTimeInterval(DesignTimeline.refreshInterval)))
  }
}

/// The group widgets (grid, list) share one configuration and one provider; the kind is the provider's.
struct DevicesGroupProvider: AppIntentTimelineProvider {
  let kind: DevicesWidgetKind

  func placeholder(in context: Context) -> DesignEntry { DesignEntry(date: Date(), design: nil) }

  func snapshot(for configuration: DevicesWidgetIntent, in context: Context) async -> DesignEntry {
    await timeline(for: configuration, in: context).entries[0]
  }

  func timeline(for configuration: DevicesWidgetIntent, in context: Context) async -> Timeline<DesignEntry> {
    await DevicesTimeline.build(
      kind: kind, title: configuration.name, picks: configuration.devices?.map(\.id) ?? [], density: configuration.density.value,
      accent: configuration.accent.tint, background: configuration.background.tint, family: context.family)
  }
}

struct DeviceProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> DesignEntry { DesignEntry(date: Date(), design: nil) }

  func snapshot(for configuration: DeviceWidgetIntent, in context: Context) async -> DesignEntry {
    await timeline(for: configuration, in: context).entries[0]
  }

  func timeline(for configuration: DeviceWidgetIntent, in context: Context) async -> Timeline<DesignEntry> {
    await DevicesTimeline.build(
      kind: .single, title: "", picks: configuration.device.map { [$0.id] } ?? [], density: .extended,
      accent: configuration.accent.tint, background: configuration.background.tint, family: context.family)
  }
}

// MARK: Widgets

/// The margin the Devices widgets draw themselves, from the token scale, after turning the system content margin off: less
/// than the system's, still clear of the rounded corners.
enum DevicesWidgetInset {
  static let points = WidgetScale.space(.l)
}

struct DominevoDeviceWidget: Widget {
  nonisolated static let kind = "DominevoDevice"
  nonisolated static let inset = DevicesWidgetInset.points

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: Self.kind, intent: DeviceWidgetIntent.self, provider: DeviceProvider()) {
      DesignEntryView(entry: $0, inset: Self.inset)
    }
    .contentMarginsDisabled()
    .configurationDisplayName("Device")
    .description("One device, with its controls.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
  }
}

struct DominevoDevicesGridWidget: Widget {
  nonisolated static let kind = "DominevoDevicesGrid"
  nonisolated static let inset = DevicesWidgetInset.points

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: Self.kind, intent: DevicesWidgetIntent.self, provider: DevicesGroupProvider(kind: .grid)) {
      DesignEntryView(entry: $0, inset: Self.inset)
    }
    .contentMarginsDisabled()
    .configurationDisplayName("Devices grid")
    .description("Several devices in a grid.")
    .supportedFamilies([.systemMedium, .systemLarge])
  }
}

struct DominevoDevicesListWidget: Widget {
  nonisolated static let kind = "DominevoDevicesList"
  nonisolated static let inset = DevicesWidgetInset.points

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: Self.kind, intent: DevicesWidgetIntent.self, provider: DevicesGroupProvider(kind: .list)) {
      DesignEntryView(entry: $0, inset: Self.inset)
    }
    .contentMarginsDisabled()
    .configurationDisplayName("Devices list")
    .description("Several devices in a list.")
    .supportedFamilies([.systemMedium, .systemLarge])
  }
}
