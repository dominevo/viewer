import AppIntents
import SwiftUI
import WidgetKit

// "To fix" (planning#1667): the system widgets straight from the widget gallery. One widget, and Edit Widget says what it shows:
// the server, the family (or the three together, or one of the administrator's summaries), the level a battery is low below and
// the background. It reads what a system design made in the app reads (`SystemReader`) and is drawn by the same faces. A row of
// a medium or large widget opens its device; a small one and the Lock Screen take one address, the app.
// Titles are build-time literals, translated through this extension's Localizable.strings (the push-kit plugin writes them from
// the locale catalogs; a spec checks every literal is in the table).

// MARK: Configuration

/// What the widget shows. A case name is the word a placed widget has STORED (`AttentionWidgetChoice.view`), so none is ever
/// renamed or reused.
enum AttentionShowOption: String, AppEnum {
  case all, batteries, consumables, offline, summary, cluster, recordings, storage

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Show"
  static let caseDisplayRepresentations: [AttentionShowOption: DisplayRepresentation] = [
    .all: "Everything to fix", .batteries: "Batteries", .consumables: "Consumables", .offline: "Offline", .summary: "System",
    .cluster: "Cluster", .recordings: "Recordings", .storage: "Space",
  ]
}

/// The level a battery is low below. A case name is the stored word (`AttentionWidgetChoice.batteryPercent`).
enum AttentionThresholdOption: String, AppEnum {
  case automatic, p10, p15, p20, p25, p30, p40, p50

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Battery low below"
  static let caseDisplayRepresentations: [AttentionThresholdOption: DisplayRepresentation] = [
    .automatic: "As in notifications", .p10: "10%", .p15: "15%", .p20: "20%", .p25: "25%", .p30: "30%", .p40: "40%", .p50: "50%",
  ]
}

struct AttentionWidgetIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "To fix widget"

  @Parameter(title: "Server", description: "Which server the widget reads. Unset: the one the app uses.")
  var server: ServerEntity?
  @Parameter(title: "Show", default: .all) var show: AttentionShowOption
  @Parameter(title: "Battery low below", default: .automatic) var threshold: AttentionThresholdOption
  @Parameter(title: "Background", default: .system) var background: CalendarBackgroundOption

  static var parameterSummary: some ParameterSummary {
    Summary {
      \.$server
      \.$show
      \.$threshold
      \.$background
    }
  }

  init() {}
}

// MARK: Timeline

struct AttentionEntry: TimelineEntry {
  let date: Date
  /// nil: a word of "Show" a newer app stored.
  let view: SystemView?
  let reading: SystemReading
  /// How many times the arrow was tapped.
  let offset: Int
  /// Where this widget's page is kept.
  let pagingKey: String
  let sizeClass: WidgetSizeClass
  /// The role whose fill tints the whole widget; nil is the system widgets' own background.
  let background: CalendarTint?
}

struct AttentionProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> AttentionEntry {
    AttentionEntry(
      date: Date(), view: .attention, reading: .problem(.noAnswer), offset: 0, pagingKey: "", sizeClass: DesignTimeline.sizeClass(context.family),
      background: nil)
  }

  func snapshot(for configuration: AttentionWidgetIntent, in context: Context) async -> AttentionEntry {
    await timeline(for: configuration, in: context).entries[0]
  }

  func timeline(for configuration: AttentionWidgetIntent, in context: Context) async -> Timeline<AttentionEntry> {
    let now = Date()
    let sizeClass = DesignTimeline.sizeClass(context.family)
    let view = AttentionWidgetChoice.view(stored: configuration.show.rawValue)
    let percent = AttentionWidgetChoice.batteryPercent(stored: configuration.threshold.rawValue)
    let key = AttentionWidgetChoice.pagingKey(server: configuration.server?.id, view: view ?? .attention, batteryPercent: percent)
    let calendar = Calendar.current
    let turned = sizeClass.isAccessory ? nil : DesignTimeline.offsets()?.effective(for: key, now: now, calendar: calendar)
    let offset = turned?.offset ?? 0
    let reading = await read(
      view, server: configuration.server?.id, percent: percent, sizeClass: sizeClass, afterTap: turned?.isTapReload(at: now) ?? false, now: now)

    // The page goes back to the first by itself, and an answer that nobody renewed starts to say when it was checked.
    let lapse = offset == 0 ? nil : turned?.expiry(calendar: calendar)
    var dates = [now]
    if let lapse, lapse > now { dates.append(lapse) }
    if case .answer(let answer) = reading, answer.freshUntil > now { dates.append(answer.freshUntil) }
    let entries = Set(dates).sorted().map { date in
      AttentionEntry(
        date: date, view: view, reading: reading, offset: lapse.map { date >= $0 } ?? false ? 0 : offset, pagingKey: key, sizeClass: sizeClass,
        background: configuration.background.tint)
    }
    return Timeline(entries: entries, policy: .after(now.addingTimeInterval(DesignTimeline.refreshInterval)))
  }

  private func read(
    _ view: SystemView?, server: String?, percent: Int?, sizeClass: WidgetSizeClass, afterTap: Bool, now: Date
  ) async -> SystemReading {
    guard let view else { return .problem(.oldApp) }
    let (access, slot) = DevicePicker.context(server: server, trace: "attention widget")
    let reader = SystemReader(
      credentials: access?.credentials, slot: slot, cache: SystemCache.appGroup(), onCredentialRefused: access?.onRefused, log: DesignHub.log)
    let reading = await reader.read(
      view, everyRow: !sizeClass.isAccessory, afterTap: afterTap, locale: SystemQuery.locale(), batteryPercent: percent, now: now)
    if case .problem(let why) = reading {
      DesignHub.log.warning("attention widget has no numbers", ["reason": why.rawValue, "view": view.rawValue])
    }
    DesignHub.log.flush()
    return reading
  }
}

// MARK: View

struct AttentionEntryView: View {
  @Environment(\.colorScheme) private var colorScheme
  let entry: AttentionEntry

  var body: some View {
    let face = SystemFaces(now: entry.date).face(entry.reading, view: entry.view, size: entry.sizeClass, offset: entry.offset)
    let links = WidgetDeepLink.regionLinksAllowed(entry.sizeClass)
    SystemWidgetView(
      face: face, size: entry.sizeClass,
      turnPage: { label in
        // The tapped arrow dims at once: the pre-rendered pending look the calendar's arrows have.
        AnyView(Toggle(isOn: false, intent: TurnSystemPageIntent(configKey: entry.pagingKey)) { label }.toggleStyle(PendingButtonStyle()))
      },
      destination: { links ? WidgetDeepLink.url(for: $0, scheme: DeviceButton.scheme) : nil }
    )
    .widgetURL(WidgetDeepLink.home(scheme: DeviceButton.scheme))
    .containerBackground(for: .widget) { backdrop }
  }

  /// The system widgets' background, or the chosen role's fill mixed over the surface as the Devices widgets have it.
  @ViewBuilder private var backdrop: some View {
    let palette = (colorScheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette
    if let role = entry.background?.role, !entry.sizeClass.isAccessory {
      role.color(in: palette).mixed(over: palette.surface, amount: WidgetBackdrop.litFill).swiftUI
    } else {
      SystemBackdrop.view(scheme: colorScheme, accessory: entry.sizeClass.isAccessory)
    }
  }
}

// MARK: Widget

struct DominevoAttentionWidget: Widget {
  nonisolated static let kind = "DominevoAttention"

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: Self.kind, intent: AttentionWidgetIntent.self, provider: AttentionProvider()) {
      AttentionEntryView(entry: $0)
    }
    .configurationDisplayName("To fix")
    .description("Low batteries, consumables and offline devices, in one place.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    .reloadedByPush()
  }
}
