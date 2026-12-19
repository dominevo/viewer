import AppIntents
import SwiftUI
import WidgetKit

/// The calendar widget (planning#1364): Agenda, Week, Month and Day from the hub's calendars and the iPhone's own.
/// All the decisions are `Calendar*` in Core; the renderer is `CalendarWidgetView`. Intent titles are build-time
/// literals, translated through this widget's Localizable.strings (the push-kit plugin writes them from the locale
/// catalogs, keyed by the English text; a spec checks every literal is in the table).

// MARK: Configuration

enum CalendarViewOption: String, AppEnum {
  case agenda, week, month, day

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Calendar view"
  static let caseDisplayRepresentations: [CalendarViewOption: DisplayRepresentation] = [
    .agenda: "Agenda", .week: "Week", .month: "Month", .day: "Day",
  ]

  var kind: CalendarViewKind { CalendarViewKind(rawValue: rawValue) ?? .agenda }
}

enum FirstWeekdayOption: String, AppEnum {
  case auto, monday, sunday, saturday

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "First weekday"
  static let caseDisplayRepresentations: [FirstWeekdayOption: DisplayRepresentation] = [
    .auto: "Automatic", .monday: "Monday", .sunday: "Sunday", .saturday: "Saturday",
  ]

  var value: CalendarFirstWeekday { CalendarFirstWeekday(rawValue: rawValue) ?? .auto }
}

struct HubCalendarEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Hub calendars"
  static var defaultQuery = HubCalendarQuery()

  let id: String
  let name: String

  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

  init(_ info: CalendarInfo) {
    id = info.id
    name = info.name
  }
}

struct PhoneCalendarEntity: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "iPhone calendars"
  static var defaultQuery = PhoneCalendarQuery()

  let id: String
  let name: String

  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

  init(_ info: CalendarInfo) {
    id = info.id
    name = info.name
  }
}

/// The calendars the configuration offers. The hub's come from its last answer (a read of the hub is tried first when a
/// credential is held), the phone's from EventKit; neither is ever made up.
enum CalendarCatalog {
  /// The calendars the picker offers: a hidden or disabled one is not.
  static func hub() async -> [CalendarInfo] { await allHub().filter(\.visible) }

  private static func allHub() async -> [CalendarInfo] {
    let store = CalendarStore.appGroup()
    let file = store?.load()
    if let access = DesignHub.access(preferredSlot: file?.slot) {
      let source = HubCalendarSource(credentials: access.credentials, calendar: .current, onCredentialRefused: access.onRefused)
      if let fresh = await source.calendars() {
        store?.update { var next = $0; next.calendars = fresh; next.calendarsUpdatedAt = Date(); return next }
        return fresh
      }
    }
    return file?.calendars ?? []
  }

  static func phone() -> [CalendarInfo] { PhoneCalendars.calendars() }
}

struct HubCalendarQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [HubCalendarEntity] {
    await CalendarCatalog.hub().filter { identifiers.contains($0.id) }.map(HubCalendarEntity.init)
  }

  func suggestedEntities() async throws -> [HubCalendarEntity] {
    await CalendarCatalog.hub().map(HubCalendarEntity.init)
  }
}

struct PhoneCalendarQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [PhoneCalendarEntity] {
    CalendarCatalog.phone().filter { identifiers.contains($0.id) }.map(PhoneCalendarEntity.init)
  }

  func suggestedEntities() async throws -> [PhoneCalendarEntity] {
    CalendarCatalog.phone().map(PhoneCalendarEntity.init)
  }
}

struct CalendarWidgetIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Calendar widget"
  static let description = IntentDescription("Your next events, from the hub and the iPhone.")

  @Parameter(title: "Calendar view", default: .agenda) var view: CalendarViewOption
  /// Empty or unset: every calendar of the hub.
  @Parameter(title: "Hub calendars") var hubCalendars: [HubCalendarEntity]?
  /// Empty or unset: every calendar of the phone.
  @Parameter(title: "iPhone calendars") var phoneCalendars: [PhoneCalendarEntity]?
  @Parameter(title: "First weekday", default: .auto) var firstWeekday: FirstWeekdayOption

  init() {}

  var config: CalendarWidgetConfig {
    CalendarWidgetConfig(
      view: view.kind, hubCalendarIds: Self.ids(hubCalendars?.map(\.id)), phoneCalendarIds: Self.ids(phoneCalendars?.map(\.id)),
      firstWeekday: firstWeekday.value)
  }

  private static func ids(_ ids: [String]?) -> [String]? { (ids?.isEmpty ?? true) ? nil : ids }
}

// MARK: The arrows

/// ‹ › and "Oggi": move the widget one period, or back to the current one. The offset is kept per configuration in the
/// App Group and lapses five minutes after the last tap and at midnight (`CalendarOffsetState`).
struct MoveCalendarIntent: AppIntent {
  static let title: LocalizedStringResource = "Move the calendar"

  @Parameter(title: "Calendar widget") var configKey: String
  @Parameter(title: "Move the calendar") var delta: Int
  @Parameter(title: "Today") var today: Bool

  init() {}

  init(configKey: String, delta: Int, today: Bool) {
    self.configKey = configKey
    self.delta = delta
    self.today = today
  }

  func perform() async throws -> some IntentResult {
    if let config = try? PushKitConfig.load(), let store = CalendarOffsetStore(config: config) {
      store.apply(key: configKey, delta: today ? nil : delta, now: Date(), calendar: .current)
    }
    WidgetCenter.shared.reloadTimelines(ofKind: DominevoCalendarWidget.kind)
    return .result()
  }
}

// MARK: Timeline

struct CalendarEntry: TimelineEntry {
  let date: Date
  let snapshot: CalendarSnapshot
  let size: CalendarSize
  let isLockScreen: Bool
  /// The configuration the entry was built with: the view draws its weekday symbols from the same calendar.
  let config: CalendarWidgetConfig
}

struct CalendarProvider: AppIntentTimelineProvider {
  /// The earliest the sources are read again; the system decides the real cadence.
  static let refreshInterval: TimeInterval = 15 * 60

  func placeholder(in context: Context) -> CalendarEntry {
    Self.entry(CalendarWidgetConfig(), family: context.family, offset: 0, now: Date(), load: CalendarLoad(calendars: [], reads: [:], cached: [:], paired: true), phoneStatus: .denied)
  }

  func snapshot(for configuration: CalendarWidgetIntent, in context: Context) async -> CalendarEntry {
    await timeline(for: configuration, in: context).entries[0]
  }

  func timeline(for configuration: CalendarWidgetIntent, in context: Context) async -> Timeline<CalendarEntry> {
    let now = Date()
    let config = configuration.config
    let lock = Self.isLockScreen(context.family)
    let calendar = Self.calendar(config)
    let state = lock ? nil : CalendarOffsetStore(config: try? PushKitConfig.load()).flatMap { $0.effective(for: config.key, now: now, calendar: calendar) }
    let offset = state?.offset ?? 0

    // The widget being here is what makes the app ask for the phone's calendars, once.
    if let pushConfig = try? PushKitConfig.load() { CalendarAccessAsk(config: pushConfig)?.markWidgetPlaced() }
    let phoneStatus = PhoneCalendars.status()

    // The period drawn and its neighbours, and the current period the widget snaps back to.
    let kind = lock ? CalendarViewKind.agenda : Self.size(context.family).effective(config.view)
    var periods = CalendarPeriods.prefetch(kind: kind, now: now, offset: offset, calendar: calendar)
    if offset != 0 { periods += CalendarPeriods.prefetch(kind: kind, now: now, offset: 0, calendar: calendar) }
    var seen = Set<String>()
    periods = periods.filter { seen.insert($0.rangeKey).inserted }

    let store = CalendarStore.appGroup()
    let access = DesignHub.access(preferredSlot: store?.load().slot)
    let hub = access.map { HubCalendarSource(credentials: $0.credentials, calendar: calendar, onCredentialRefused: $0.onRefused) }
    let load = await CalendarLoader.load(periods: periods, hub: hub, store: store, now: now)

    var entries = [Self.entry(config, family: context.family, offset: offset, now: now, load: load, phoneStatus: phoneStatus)]
    // The widget snaps back to the current period by itself when the offset lapses.
    if let state {
      let expiry = state.expiry(calendar: calendar)
      if expiry > now {
        entries.append(Self.entry(config, family: context.family, offset: 0, now: expiry, load: load, phoneStatus: phoneStatus))
      }
    }
    let midnight = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) ?? now.addingTimeInterval(Self.refreshInterval)
    return Timeline(entries: entries, policy: .after(min(now.addingTimeInterval(Self.refreshInterval), midnight)))
  }

  // MARK: Entry

  static func entry(
    _ config: CalendarWidgetConfig, family: WidgetFamily, offset: Int, now: Date, load: CalendarLoad, phoneStatus: PhoneCalendarAccess
  ) -> CalendarEntry {
    let calendar = Self.calendar(config)
    let locale = Locale.current
    let lock = isLockScreen(family)
    let size = Self.size(family)
    let kind = lock ? CalendarViewKind.agenda : size.effective(config.view)
    let period = CalendarPeriods.period(kind: kind, now: now, offset: lock ? 0 : offset, calendar: calendar)
    let phoneRead = CalendarAccessAsk.readsPhone(phoneStatus)
    let phone = phoneRead ? PhoneCalendars.events(range: period.range, calendarIds: config.phoneCalendarIds) : []
    let snapshot =
      lock
      ? CalendarSnapshot.lockScreen(config: config, now: now, calendar: calendar, locale: locale, load: load, phone: phone, phoneRead: phoneRead)
      : CalendarSnapshot.make(config: config, size: size, offset: offset, now: now, calendar: calendar, locale: locale, load: load, phone: phone, phoneRead: phoneRead)
    return CalendarEntry(date: now, snapshot: snapshot, size: size, isLockScreen: lock, config: config)
  }

  static func calendar(_ config: CalendarWidgetConfig) -> Calendar {
    CalendarPeriods.calendar(base: .current, firstWeekday: config.firstWeekday, locale: .current)
  }

  static func isLockScreen(_ family: WidgetFamily) -> Bool {
    family == .accessoryRectangular || family == .accessoryCircular || family == .accessoryInline
  }

  static func size(_ family: WidgetFamily) -> CalendarSize {
    switch family {
    case .systemMedium: return .medium
    case .systemLarge, .systemExtraLarge: return .large
    default: return .small
    }
  }
}

extension CalendarOffsetStore {
  /// The store of the widget's own App Group, when the build has one.
  fileprivate init?(config: PushKitConfig?) {
    guard let config else { return nil }
    self.init(config: config)
  }
}

// MARK: View

struct CalendarEntryView: View {
  @Environment(\.widgetFamily) private var family
  let entry: CalendarEntry

  var body: some View {
    let env = CalendarEnvironmentValue(calendar: CalendarProvider.calendar(entry.config), locale: .current)
    switch family {
    case .accessoryRectangular:
      CalendarRectangularView(snapshot: entry.snapshot, env: env).containerBackground(.fill.tertiary, for: .widget)
    case .accessoryCircular:
      CalendarCircularView(now: entry.date, env: env).containerBackground(.fill.tertiary, for: .widget)
    default:
      CalendarWidgetView(snapshot: entry.snapshot, size: entry.size, env: env)
        .containerBackground(.background, for: .widget)
    }
  }
}

struct DominevoCalendarWidget: Widget {
  nonisolated static let kind = CalendarStore.widgetKind

  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: Self.kind, intent: CalendarWidgetIntent.self, provider: CalendarProvider()) {
      CalendarEntryView(entry: $0)
    }
    .configurationDisplayName("Calendar")
    .description("Your next events, from the hub and the iPhone.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryCircular])
  }
}
