import AppIntents
import SwiftUI
import WidgetKit

/// The three Devices widgets (planning#1417): Device (one device), Devices grid and Devices list. Each device is drawn from the
/// level design the hub gives it (`getDeviceDesigns`) by `LevelInterpreter`, at a fixed cell size in a `LevelGrid`
/// (`LevelWidgetPlan` says which cells), and a tap runs through the command intents of `DominevoDevicesWidget.swift`.
/// Intent titles are build-time literals, translated through this extension's Localizable.strings (the push-kit plugin writes
/// them from the locale catalogs; a spec checks every literal is in the table). The background is the calendar's own option.

// MARK: Configuration

enum DevicesDensityOption: String, AppEnum {
  case compact, extended

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Density"
  static let caseDisplayRepresentations: [DevicesDensityOption: DisplayRepresentation] = [
    .compact: "Compact", .extended: "Extended",
  ]

  var value: LevelWidgetDensity { self == .compact ? .compact : .extended }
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

/// A server a widget reads (planning#1391): its id is the credential slot. A slot that no longer has a credential keeps
/// its id (`init(id:)`), so a configuration is never silently moved to another server.
struct ServerEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Server"
  static var defaultQuery = ServerQuery()

  let id: String
  let name: String

  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

  init(_ option: WidgetServerOption) {
    id = option.slot
    name = option.name
  }

  init(id: String) {
    self.id = id
    name = "Server"
  }
}

struct ServerQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [ServerEntity] {
    let known = DesignHub.servers()
    return identifiers.map { id in known.first { $0.slot == id }.map(ServerEntity.init) ?? ServerEntity(id: id) }
  }

  func suggestedEntities() async throws -> [ServerEntity] {
    DesignHub.servers().map(ServerEntity.init)
  }
}

struct ContainerQuery: EntityQuery {
  /// The server of the widget being configured: the container list is the one of that server.
  @IntentParameterDependency<DeviceWidgetIntent>(\.$server) var single
  @IntentParameterDependency<DevicesWidgetIntent>(\.$server) var multiple
  @IntentParameterDependency<DevicesListWidgetIntent>(\.$server) var list

  private var server: String? { single?.server.id ?? multiple?.server.id ?? list?.server.id }

  /// Asked before every timeline of a configured widget, so it is a lookup by id (`DevicePickerCatalog.resolveContainers`)
  /// and never the read of the hub's whole list. Each id names its own hub.
  func entities(for identifiers: [String]) async throws -> [ContainerEntity] {
    var known: [DevicePick: DevicePickerContainer] = [:]
    for (slot, picked) in DevicePicker.bySlot(identifiers) {
      known.merge(
        await DevicePickerCatalog.resolveContainers(
          picked: picked, credentials: DevicePicker.askingCredentials(slot: slot, trace: "container picker lookup"), slot: slot,
          http: URLSessionHTTP(), cache: DevicePickerStore.appGroup(),
          log: DesignHub.log, memo: DevicePicker.memo)
      ) { first, _ in first }
    }
    return identifiers.map { id in
      guard let pick = DevicePick(id: id), let container = known[pick] else { return ContainerEntity(id: id) }
      return ContainerEntity(pick: pick, name: container.name, iconPNG: DevicePickerIcon.png(key: container.icon, log: DesignHub.log))
    }
  }

  func suggestedEntities() async throws -> [ContainerEntity] {
    await DevicePicker.containers(server: server)
  }
}

/// The devices the picker offers: the hub's (read first), else the last list it gave for THIS hub, else none; each way
/// logs a reason.
enum DevicePicker {
  /// The slot the widget reads under (the server picked on it, else the one the app stamped) and the credential for it.
  static func context(server: String?, trace: String) -> (access: DesignHub.Access?, slot: String?) {
    let preferred = WidgetServer.preferredSlot(picked: server, active: WidgetDesignStore.appGroup()?.load().slot)
    let access = DesignHub.access(preferredSlot: preferred, trace: trace)
    return (access, access?.slot ?? preferred)
  }

  /// The offered entries as sections (a container with its children; the rest on their own), and the slot they belong to.
  /// What this extension process last listed: a keystroke in the search filters it and never reads the hub.
  static let memo = DevicePickerMemo()

  static func groups(
    in container: ContainerEntity? = nil, server: String?, policy: DevicePickerPolicy = .refresh
  ) async -> [(title: String?, devices: [DeviceEntity])] {
    let (access, slot) = context(server: server, trace: "device picker")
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

  /// The credential a lookup of `slot`'s picks may ask with: that hub's own, or none (the held list still answers under
  /// the pick's slot). A lookup runs before every timeline, so how the credential resolved is logged once per window.
  static func askingCredentials(slot: String, trace: String) -> ApiCredentials? {
    let due = HubLookupGate.process.due("access:\(trace):\(slot)", now: Date())
    let access = DesignHub.access(preferredSlot: slot, trace: due ? trace : nil)
    return DevicePickerCatalog.askingCredentials(access?.credentials, heldFor: access?.slot, pickSlot: slot)
  }

  /// The picked ids by the hub each names, in the order first seen; a string that is not a pick is in none.
  static func bySlot(_ identifiers: [String]) -> [(slot: String, picked: [String])] {
    var order: [String] = []
    var groups: [String: [String]] = [:]
    for id in identifiers {
      guard let slot = DevicePick(id: id)?.slot else { continue }
      if groups[slot] == nil { order.append(slot) }
      groups[slot, default: []].append(id)
    }
    return order.map { ($0, groups[$0] ?? []) }
  }

  /// The containers the picker offers (it is opened by a person: the list is refreshed past its freshness window): the
  /// ones that have children, with their catalogue icon, under the slot the widget reads under.
  static func containers(server: String?) async -> [ContainerEntity] {
    let (access, slot) = context(server: server, trace: "container picker")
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
    in container: ContainerEntity?, server: String?, policy: DevicePickerPolicy, where keep: (DeviceEntity) -> Bool
  ) async -> IntentItemCollection<DeviceEntity> {
    let sections = await groups(in: container, server: server, policy: policy).compactMap { group -> IntentItemSection<DeviceEntity>? in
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
  @IntentParameterDependency<DevicesListWidgetIntent>(\.$container) var list

  @IntentParameterDependency<DeviceWidgetIntent>(\.$server) var singleServer
  @IntentParameterDependency<DevicesWidgetIntent>(\.$server) var multipleServer
  @IntentParameterDependency<DevicesListWidgetIntent>(\.$server) var listServer

  private var container: ContainerEntity? { single?.container ?? multiple?.container ?? list?.container }
  private var server: String? { singleServer?.server.id ?? multipleServer?.server.id ?? listServer?.server.id }

  /// Every picked id comes back, named when a list of the hub it was picked on knows it and by its id otherwise. Each pick
  /// names its own hub (`<slot>:<id>`), so widgets of two servers resolve against their own lists.
  /// Asked before every timeline of a configured widget: a lookup by id (`DevicePickerCatalog.resolve`), which answers
  /// from the list already held and never reads the hub's whole list.
  func entities(for identifiers: [String]) async throws -> [DeviceEntity] {
    var names: [DevicePick: String] = [:]
    for (slot, picked) in DevicePicker.bySlot(identifiers) {
      names.merge(
        await DevicePickerCatalog.resolve(
          picked: picked, credentials: DevicePicker.askingCredentials(slot: slot, trace: "device picker lookup"), slot: slot,
          http: URLSessionHTTP(),
          cache: DevicePickerStore.appGroup(), log: DesignHub.log, memo: DevicePicker.memo)
      ) { first, _ in first }
    }
    return identifiers.map { id in
      guard let pick = DevicePick(id: id), let name = names[pick] else { return DeviceEntity(id: id) }
      return DeviceEntity(pick: pick, name: name)
    }
  }

  /// The search matches the whole name, so a container's name finds its children and a child's name finds it. It filters
  /// the list already at hand and never reads the hub: it runs on every keystroke.
  func entities(matching string: String) async throws -> IntentItemCollection<DeviceEntity> {
    await DevicePicker.collection(in: container, server: server, policy: .search) { $0.name.localizedCaseInsensitiveContains(string) }
  }

  /// One section per container, listing its children; the devices that group nothing sit in their own section.
  func suggestedEntities() async throws -> IntentItemCollection<DeviceEntity> {
    await DevicePicker.collection(in: container, server: server, policy: .refresh) { _ in true }
  }
}

struct DevicesWidgetIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Devices widget"

  @Parameter(title: "Server", description: "Which server the widget reads. Unset: the one the app uses.")
  var server: ServerEntity?
  @Parameter(
    title: "Layout",
    description: "Automatic keeps the devices and density set here. A saved layout brings its own devices, places and labels.")
  var layout: GridLayoutEntity?
  @Parameter(title: "Filter by container", description: "Only narrows the device list offered below; it does not change what the widget shows.")
  var container: ContainerEntity?
  @Parameter(title: "Devices") var devices: [DeviceEntity]?
  @Parameter(title: "Density", default: .extended) var density: DevicesDensityOption
  @Parameter(title: "Background", default: .system) var background: CalendarBackgroundOption

  static var parameterSummary: some ParameterSummary {
    Summary {
      \.$server
      \.$layout
      \.$container
      \.$devices
      \.$density
      \.$background
    }
  }

  init() {}
}

/// The list's own configuration: the grid's, without the density (a list row always has its action strip). A separate intent so
/// the grid keeps its Density and the list has none to show.
struct DevicesListWidgetIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Devices widget"

  @Parameter(title: "Server", description: "Which server the widget reads. Unset: the one the app uses.")
  var server: ServerEntity?
  @Parameter(title: "Filter by container", description: "Only narrows the device list offered below; it does not change what the widget shows.")
  var container: ContainerEntity?
  @Parameter(title: "Devices") var devices: [DeviceEntity]?
  @Parameter(title: "Background", default: .system) var background: CalendarBackgroundOption

  static var parameterSummary: some ParameterSummary {
    Summary {
      \.$server
      \.$container
      \.$devices
      \.$background
    }
  }

  init() {}
}

struct DeviceWidgetIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Device widget"

  @Parameter(title: "Server", description: "Which server the widget reads. Unset: the one the app uses.")
  var server: ServerEntity?
  @Parameter(title: "Filter by container", description: "Only narrows the device list offered below; it does not change what the widget shows.")
  var container: ContainerEntity?
  @Parameter(title: "Device") var device: DeviceEntity?
  @Parameter(title: "Background", default: .system) var background: CalendarBackgroundOption

  init() {}
}

// MARK: Timeline

/// One refresh of a Devices widget: the cells already drawn at their fixed size, or the words that say why there are none.
struct LevelEntry: TimelineEntry {
  let date: Date
  let grid: LevelGrid
  let cells: [LevelGridCell]
  /// Why nothing is drawn ("pick devices", "unavailable"); nil when a device is.
  let hint: String?
  /// The role whose fill tints the whole widget; nil is the system background.
  let background: CalendarTint?

  static func placeholder(_ frame: CGSize) -> LevelEntry {
    LevelEntry(date: Date(), grid: LevelGrid(width: frame.width, height: frame.height, columns: 1, rows: 1), cells: [], hint: nil, background: nil)
  }
}

enum DevicesTimeline {
  static func size(_ family: WidgetFamily) -> LevelWidgetSize {
    switch family {
    case .systemMedium: return .medium
    case .systemLarge, .systemExtraLarge: return .large
    default: return .small
    }
  }

  /// The tiles, designs and values of `picks`, under the credential of the widget's server (none: nothing is read, the cached
  /// designs of the picks are the answer).
  static func readDevices(picks: [String], access: DesignHub.Access?) async -> [LevelDevice] {
    await LevelDevicesRead.read(
      picks: picks, signedInSlot: access?.slot, tiles: HubWidgetTilesSource(credentials: access?.credentials),
      values: HubWidgetValueSource(credentials: access?.credentials, onCredentialRefused: access?.onRefused),
      designs: { ids, standIn in
        guard let slot = access?.slot else { return [:] }
        return await LevelDesignsRead.read(
          credentials: access?.credentials, deviceIds: ids, slot: slot, cache: LevelDesignCache.appGroup(), log: DesignHub.log, standIn: standIn)
      }, log: DesignHub.log)
  }

  /// Reads the tiles, the designs and the values of the picks and draws each in its cell. Only the picks of the widget's own server
  /// are read (a pick of another hub is refused and logged, nothing is asked of the hub for it) and every command is stamped with
  /// that hub. An empty widget says why in words, and the reason is logged (counts only).
  static func build(
    kind: LevelWidgetKind, server: String?, picks: [String], density: LevelWidgetDensity, background: CalendarTint?, family: WidgetFamily,
    frame: CGSize
  ) async -> Timeline<LevelEntry> {
    let now = Date()
    var devices: [LevelDevice] = []
    if picks.isEmpty {
      DesignHub.log.info("devices widget nothing picked", ["kind": kind.rawValue])
    } else {
      let access = DesignHub.access(server: server, trace: "devices widget")
      if access == nil {
        DesignHub.log.warning("devices widget no credential", ["kind": kind.rawValue, "server": server == nil ? "active" : "picked"])
      }
      devices = await readDevices(picks: picks, access: access)
    }
    let plan = LevelWidgetPlan.make(kind: kind, density: density, size: size(family), frame: frame, devices: devices.count)
    let cells = zip(devices, plan.slots).map { device, cell in
      LevelGridCell(
        cell: cell, span: 1,
        draw: LevelInterpreter.draw(device, cell: cell, width: plan.grid.cellWidth(), height: plan.grid.cellHeight(cell)))
    }
    DesignHub.log.flush()
    let hint = cells.isEmpty ? (picks.isEmpty ? WidgetText.devicesPick() : WidgetText.devicesUnavailable()) : nil
    let entry = LevelEntry(date: now, grid: plan.grid, cells: cells, hint: hint, background: background)
    return Timeline(entries: [entry], policy: .after(now.addingTimeInterval(DesignTimeline.refreshInterval)))
  }
}

/// The grid's provider.
struct DevicesGridProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> LevelEntry { .placeholder(context.displaySize) }

  func snapshot(for configuration: DevicesWidgetIntent, in context: Context) async -> LevelEntry {
    await timeline(for: configuration, in: context).entries[0]
  }

  func timeline(for configuration: DevicesWidgetIntent, in context: Context) async -> Timeline<LevelEntry> {
    if let layout = configuration.layout, layout.id != GridLayoutPick.automaticId {
      return await DevicesTimeline.buildLayout(
        pick: layout.id, server: configuration.server?.id, background: configuration.background.tint, family: context.family,
        frame: context.displaySize)
    }
    return await DevicesTimeline.build(
      kind: .grid, server: configuration.server?.id, picks: configuration.devices?.map(\.id) ?? [], density: configuration.density.value,
      background: configuration.background.tint, family: context.family, frame: context.displaySize)
  }
}

struct DevicesListProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> LevelEntry { .placeholder(context.displaySize) }

  func snapshot(for configuration: DevicesListWidgetIntent, in context: Context) async -> LevelEntry {
    await timeline(for: configuration, in: context).entries[0]
  }

  func timeline(for configuration: DevicesListWidgetIntent, in context: Context) async -> Timeline<LevelEntry> {
    await DevicesTimeline.build(
      kind: .list, server: configuration.server?.id, picks: configuration.devices?.map(\.id) ?? [], density: .extended,
      background: configuration.background.tint, family: context.family, frame: context.displaySize)
  }
}

struct DeviceProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> LevelEntry { .placeholder(context.displaySize) }

  func snapshot(for configuration: DeviceWidgetIntent, in context: Context) async -> LevelEntry {
    await timeline(for: configuration, in: context).entries[0]
  }

  func timeline(for configuration: DeviceWidgetIntent, in context: Context) async -> Timeline<LevelEntry> {
    await DevicesTimeline.build(
      kind: .device, server: configuration.server?.id, picks: configuration.device.map { [$0.id] } ?? [], density: .extended,
      background: configuration.background.tint, family: context.family, frame: context.displaySize)
  }
}

// MARK: View

struct LevelEntryView: View {
  @Environment(\.colorScheme) private var colorScheme
  let entry: LevelEntry

  var body: some View {
    Group {
      if let hint = entry.hint {
        Text(hint).font(.footnote).padding(LevelGrid.marginSide)
      } else {
        LevelGridView(grid: entry.grid, cells: entry.cells) { action, command, child in
          DeviceButton.wrap(action, command, child, owner: "devices-widget")
        }
      }
    }
    .containerBackground(for: .widget) { backdrop }
  }

  /// The surface, or the chosen role's fill mixed over it.
  @ViewBuilder private var backdrop: some View {
    let palette = (colorScheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette
    if let role = entry.background?.role {
      role.color(in: palette).mixed(over: palette.surface, amount: WidgetBackdrop.litFill).swiftUI
    } else {
      palette.surface.swiftUI
    }
  }
}

// MARK: Widgets

struct DominevoDeviceWidget: Widget {
  nonisolated static let kind = "DominevoDevice"

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: Self.kind, intent: DeviceWidgetIntent.self, provider: DeviceProvider()) {
      LevelEntryView(entry: $0)
    }
    .contentMarginsDisabled()
    .configurationDisplayName("Device")
    .description("One device, with its controls.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    .reloadedByPush()
  }
}

struct DominevoDevicesGridWidget: Widget {
  nonisolated static let kind = "DominevoDevicesGrid"

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: Self.kind, intent: DevicesWidgetIntent.self, provider: DevicesGridProvider()) {
      LevelEntryView(entry: $0)
    }
    .contentMarginsDisabled()
    .configurationDisplayName("Devices grid")
    .description("Several devices in a grid.")
    .supportedFamilies([.systemMedium, .systemLarge])
    .reloadedByPush()
  }
}

struct DominevoDevicesListWidget: Widget {
  nonisolated static let kind = "DominevoDevicesList"

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: Self.kind, intent: DevicesListWidgetIntent.self, provider: DevicesListProvider()) {
      LevelEntryView(entry: $0)
    }
    .contentMarginsDisabled()
    .configurationDisplayName("Devices list")
    .description("Several devices in a list.")
    .supportedFamilies([.systemMedium, .systemLarge])
    .reloadedByPush()
  }
}
