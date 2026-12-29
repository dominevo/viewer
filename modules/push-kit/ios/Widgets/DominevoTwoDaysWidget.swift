import AppIntents
import SwiftUI
import WidgetKit

/// "Today and tomorrow" (planning#1732): the events of the chosen calendars and the forecast of the home, never more than two
/// days. It reads what the calendar widget reads, through the same cache, and `TwoDaysFace` (Core) decides what it says. Its
/// literals are translated through the extension's Localizable.strings like the calendar widget's.

struct TwoDaysWidgetIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Today and tomorrow"
  static let description = IntentDescription("Your events and the weather, today and tomorrow.")

  /// The calendar widget's rule: with none picked anywhere the widget asks to choose.
  @Parameter(title: "Hub calendars") var hubCalendars: [HubCalendarEntity]?
  @Parameter(title: "iPhone calendars") var phoneCalendars: [PhoneCalendarEntity]?

  init() {}

  var config: CalendarWidgetConfig {
    CalendarWidgetConfig.picked(view: .day, hub: hubCalendars?.map(\.id), phone: phoneCalendars?.map(\.id), firstWeekday: .auto)
  }
}

struct TwoDaysEntry: TimelineEntry {
  let date: Date
  /// nil: the gallery's placeholder.
  let face: TwoDaysFace?
}

struct TwoDaysProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> TwoDaysEntry { TwoDaysEntry(date: Date(), face: nil) }

  func snapshot(for configuration: TwoDaysWidgetIntent, in context: Context) async -> TwoDaysEntry {
    await timeline(for: configuration, in: context).entries[0]
  }

  func timeline(for configuration: TwoDaysWidgetIntent, in context: Context) async -> Timeline<TwoDaysEntry> {
    let now = Date()
    let config = configuration.config
    let calendar = CalendarPeriods.calendar(base: .current, firstWeekday: .auto, locale: .current)
    if let pushConfig = try? PushKitConfig.load() { CalendarAccessAsk(config: pushConfig)?.markWidgetPlaced() }
    let phoneRead = CalendarAccessAsk.readsPhone(PhoneCalendars.status())
    let store = CalendarStore.appGroup()
    let access = DesignHub.access(preferredSlot: store?.load().slot)
    let hub = access.map { HubCalendarSource(credentials: $0.credentials, calendar: calendar, onCredentialRefused: $0.onRefused) }
    // The day after tomorrow too: at midnight it is tomorrow, before the next read.
    let periods = (0...2).map { CalendarPeriods.period(kind: .day, now: now, offset: $0, calendar: calendar) }
    async let weather = DesignWeather.read(now: now).forecast
    let load = await CalendarLoader.load(periods: periods, hub: hub, store: store, now: now)
    let sky = await weather

    func snapshots(_ moment: Date) -> [CalendarSnapshot] {
      (0...1).map { offset in
        let period = CalendarPeriods.period(kind: .day, now: moment, offset: offset, calendar: calendar)
        let phone = config.phoneEvents(phoneRead: phoneRead) { PhoneCalendars.events(range: period.range, calendarIds: $0) }
        return CalendarSnapshot.make(
          config: config, size: .small, offset: offset, now: moment, calendar: calendar, locale: .current, load: load, phone: phone, phoneRead: phoneRead)
      }
    }
    func entry(_ moment: Date, _ days: [CalendarSnapshot]) -> TwoDaysEntry {
      TwoDaysEntry(date: moment, face: TwoDaysFace.make(snapshots: days, weather: sky, now: moment, calendar: calendar, locale: .current))
    }

    // What has ended leaves today's list without waiting for the next read, and midnight turns the days.
    let today = snapshots(now)
    let changes = CalendarLayout.boundaries(today[0].events, now: now, calendar: calendar, limit: DesignTimeline.maxBoundaries)
    var entries = ([now] + changes).map { entry($0, today) }
    var next = now.addingTimeInterval(DesignTimeline.refreshInterval)
    if let midnight = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) {
      entries.append(entry(midnight, snapshots(midnight)))
      next = min(next, midnight)
    }
    DesignHub.log.info(
      "two days widget read", ["ms": load.stats.milliseconds, "hub": load.stats.hub, "missing": load.stats.missing, "weather": sky != nil])
    DesignHub.log.flush()
    return Timeline(entries: entries, policy: .after(next))
  }
}

struct TwoDaysEntryView: View {
  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var colorScheme
  let entry: TwoDaysEntry

  var body: some View {
    let size = DesignTimeline.sizeClass(family)
    let links = WidgetDeepLink.regionLinksAllowed(size)
    Group {
      if let face = entry.face { TwoDaysView(face: face, size: size, landing: { links ? Self.url($0) : nil }) } else { Color.clear }
    }
    .widgetURL(entry.face?.days.first.flatMap { Self.url($0.link) })
    .containerBackground(for: .widget) { (colorScheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette.surface.swiftUI }
  }

  private static func url(_ target: String) -> URL? {
    WidgetDeepLink.url(forLanding: WidgetDeepLink.calendarAppId, target: target, scheme: DeviceButton.scheme)
  }
}

struct DominevoTwoDaysWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: CalendarStore.twoDaysKind, intent: TwoDaysWidgetIntent.self, provider: TwoDaysProvider()) {
      TwoDaysEntryView(entry: $0)
    }
    .contentMarginsDisabled()
    .configurationDisplayName("Today and tomorrow")
    .description("Your events and the weather, today and tomorrow.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
  }
}
