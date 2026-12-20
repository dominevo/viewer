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

/// Declared for the chart the series source will draw (phase 5); not in the parameter summary until then.
enum DevicesChartOption: String, AppEnum {
  case auto, always, never

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Chart"
  static let caseDisplayRepresentations: [DevicesChartOption: DisplayRepresentation] = [
    .auto: "Auto", .always: "Always", .never: "Never",
  ]
}

enum DevicesPeriodOption: String, AppEnum {
  case sixHours, day, week

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Period"
  static let caseDisplayRepresentations: [DevicesPeriodOption: DisplayRepresentation] = [
    .sixHours: "6 hours", .day: "24 hours", .week: "7 days",
  ]
}

struct DeviceEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Device"
  static var defaultQuery = DeviceQuery()

  let id: Int
  let name: String

  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

  init(_ entry: DevicePickerEntry) {
    id = entry.id
    name = entry.name
  }
}

/// The devices the picker offers: the hub's (read first), else the last list it gave, else none; each way logs a reason.
enum DevicePicker {
  static func entries() async -> [DevicePickerEntry] {
    let slot = WidgetDesignStore.appGroup()?.load().slot
    let access = DesignHub.access(preferredSlot: slot, trace: "device picker")
    return await DevicePickerCatalog.entries(
      credentials: access?.credentials, http: URLSessionHTTP(), cache: DevicePickerStore.appGroup(), log: DesignHub.log)
  }
}

struct DeviceQuery: EntityQuery, EntityStringQuery {
  func entities(for identifiers: [Int]) async throws -> [DeviceEntity] {
    await DevicePicker.entries().filter { identifiers.contains($0.id) }.map(DeviceEntity.init)
  }

  func entities(matching string: String) async throws -> [DeviceEntity] {
    await DevicePicker.entries().filter { $0.name.localizedCaseInsensitiveContains(string) }.map(DeviceEntity.init)
  }

  func suggestedEntities() async throws -> [DeviceEntity] {
    await DevicePicker.entries().map(DeviceEntity.init)
  }
}

struct DevicesWidgetIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Devices widget"

  @Parameter(title: "Title", default: "") var name: String
  @Parameter(title: "Devices") var devices: [DeviceEntity]?
  @Parameter(title: "Density", default: .extended) var density: DevicesDensityOption
  @Parameter(title: "Chart", default: .auto) var chart: DevicesChartOption
  @Parameter(title: "Period", default: .day) var period: DevicesPeriodOption
  @Parameter(title: "Accent", default: .dominevo) var accent: CalendarAccentOption
  @Parameter(title: "Background", default: .system) var background: CalendarBackgroundOption

  static var parameterSummary: some ParameterSummary {
    Summary {
      \.$name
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

  @Parameter(title: "Device") var device: DeviceEntity?
  @Parameter(title: "Accent", default: .dominevo) var accent: CalendarAccentOption
  @Parameter(title: "Background", default: .system) var background: CalendarBackgroundOption

  init() {}
}

// MARK: Timeline

enum DevicesTimeline {
  /// Reads the tiles the options pick and builds the one entry. An empty list is said in words: "pick devices" when
  /// nothing is picked, "unavailable" when the hub gave none of those picked; both are logged (ids and counts only).
  static func build(kind: DevicesWidgetKind, options: WidgetDevicesOptions, family: WidgetFamily) async -> Timeline<DesignEntry> {
    let now = Date()
    let design = WidgetDevicesPresets.design(kind: kind, options: options)
    let sizeClass = DesignTimeline.sizeClass(family)
    var data = WidgetData()
    if options.deviceIds.isEmpty {
      DesignHub.log.info("devices widget nothing picked", ["kind": kind.rawValue])
      data = data.with(devicesHint: WidgetText.devicesPick())
    } else {
      let access = DesignHub.access(preferredSlot: WidgetDesignStore.appGroup()?.load().slot)
      if access == nil { DesignHub.log.warning("devices widget no credential", ["kind": kind.rawValue]) }
      if let source = design.sources.first {
        let tiles = await HubWidgetTilesSource(credentials: access?.credentials).tiles(deviceIds: options.deviceIds)
        if tiles.count < options.deviceIds.count {
          DesignHub.log.warning(
            "devices widget tiles missing", ["kind": kind.rawValue, "picked": options.deviceIds.count, "read": tiles.count])
        }
        data = data.with(tilesFor: source, tiles: tiles, now: now, density: options.density)
      }
      data = data.with(devicesHint: WidgetText.devicesUnavailable())
    }
    DesignHub.log.flush()
    data.backdrop = options.background?.role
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
    let options = WidgetDevicesOptions(
      title: configuration.name, deviceIds: configuration.devices?.map(\.id) ?? [], density: configuration.density.value,
      accent: configuration.accent.tint, background: configuration.background.tint)
    return await DevicesTimeline.build(kind: kind, options: options, family: context.family)
  }
}

struct DeviceProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> DesignEntry { DesignEntry(date: Date(), design: nil) }

  func snapshot(for configuration: DeviceWidgetIntent, in context: Context) async -> DesignEntry {
    await timeline(for: configuration, in: context).entries[0]
  }

  func timeline(for configuration: DeviceWidgetIntent, in context: Context) async -> Timeline<DesignEntry> {
    let options = WidgetDevicesOptions(
      title: "", deviceIds: configuration.device.map { [$0.id] } ?? [], density: .extended,
      accent: configuration.accent.tint, background: configuration.background.tint)
    return await DevicesTimeline.build(kind: .single, options: options, family: context.family)
  }
}

// MARK: Widgets

struct DominevoDeviceWidget: Widget {
  nonisolated static let kind = "DominevoDevice"

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: Self.kind, intent: DeviceWidgetIntent.self, provider: DeviceProvider()) {
      DesignEntryView(entry: $0)
    }
    .configurationDisplayName("Device")
    .description("One device, with its controls.")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}

struct DominevoDevicesGridWidget: Widget {
  nonisolated static let kind = "DominevoDevicesGrid"

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: Self.kind, intent: DevicesWidgetIntent.self, provider: DevicesGroupProvider(kind: .grid)) {
      DesignEntryView(entry: $0)
    }
    .configurationDisplayName("Devices grid")
    .description("Several devices in a grid.")
    .supportedFamilies([.systemMedium, .systemLarge])
  }
}

struct DominevoDevicesListWidget: Widget {
  nonisolated static let kind = "DominevoDevicesList"

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: Self.kind, intent: DevicesWidgetIntent.self, provider: DevicesGroupProvider(kind: .list)) {
      DesignEntryView(entry: $0)
    }
    .configurationDisplayName("Devices list")
    .description("Several devices in a list.")
    .supportedFamilies([.systemMedium, .systemLarge])
  }
}
