import AppIntents
import SwiftUI
import WidgetKit

/// The watch calendar complications (planning#1386). They have no renderer: each one is a preset of the widget engine
/// (`WidgetCalendarComplications`), the same calendar source the phone widget reads, drawn by the same host
/// (`WidgetDrawView`). This file holds only what is the watch's: the calendar pick, the timeline and the family frame.
/// Intent titles are build-time literals, translated through the widget's Localizable.strings (a spec checks them).

// MARK: Configuration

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

struct HubCalendarQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [HubCalendarEntity] {
    await WatchCalendarHub.catalog().filter { identifiers.contains($0.id) }.map(HubCalendarEntity.init)
  }

  func suggestedEntities() async throws -> [HubCalendarEntity] {
    await WatchCalendarHub.catalog().map(HubCalendarEntity.init)
  }
}

/// One intent for the four complications: each placed complication keeps its own pick.
struct CalendarComplicationIntent: WidgetConfigurationIntent {
  static let title: LocalizedStringResource = "Calendar"
  static let description = IntentDescription("The hub calendars this complication reads. Tap to open the app.")

  /// Empty or unset: every calendar of the hub.
  @Parameter(title: "Hub calendars") var hubCalendars: [HubCalendarEntity]?

  init() {}

  var options: WidgetCalendarOptions {
    let ids = hubCalendars?.map(\.id)
    return WidgetCalendarOptions(view: .agenda, hub: (ids?.isEmpty ?? true) ? nil : ids)
  }
}

// MARK: Timeline

struct CalendarComplicationEntry: TimelineEntry {
  let date: Date
  let design: WidgetDesign
  let data: WidgetData
}

struct CalendarComplicationProvider: AppIntentTimelineProvider {
  let kind: WidgetCalendarComplications.Kind

  /// How often the hub is read again; entries inside the window need no read.
  static let refreshInterval: TimeInterval = 15 * 60

  func placeholder(in context: Context) -> CalendarComplicationEntry {
    CalendarComplicationEntry(
      date: Date(), design: WidgetCalendarComplications.design(kind, options: WidgetCalendarOptions()), data: WidgetData())
  }

  /// No suggested pick: the default reads every hub calendar.
  func recommendations() -> [AppIntentRecommendation<CalendarComplicationIntent>] { [] }

  func snapshot(for configuration: CalendarComplicationIntent, in context: Context) async -> CalendarComplicationEntry {
    await timeline(for: configuration, in: context).entries[0]
  }

  func timeline(for configuration: CalendarComplicationIntent, in context: Context) async -> Timeline<CalendarComplicationEntry> {
    let now = Date()
    let options = configuration.options
    let design = WidgetCalendarComplications.design(kind, options: options)
    let calendar = CalendarPeriods.calendar(base: .current, firstWeekday: options.firstWeekday, locale: .current)
    let period = CalendarPeriods.period(kind: .agenda, now: now, offset: 0, calendar: calendar)
    let hub = await WatchCalendarHub.source(calendar: calendar)
    let load = await CalendarLoader.load(periods: [period], hub: hub, store: CalendarStore.appGroup(), now: now)
    let events = WidgetCalendarComplications.events(load: load, now: now, calendar: calendar)
    let entries = WidgetCalendarComplications.entryDates(kind, events: events, now: now).map { date in
      CalendarComplicationEntry(
        date: date, design: design,
        data: WidgetCalendarComplications.data(options: options, load: load, now: date, calendar: calendar, locale: .current))
    }
    return Timeline(entries: entries, policy: .after(now.addingTimeInterval(Self.refreshInterval)))
  }
}

// MARK: View

struct CalendarComplicationView: View {
  @Environment(\.widgetFamily) private var family
  let entry: CalendarComplicationEntry

  private var sizeClass: WidgetSizeClass {
    switch family {
    case .accessoryCircular: return .accessoryCircular
    case .accessoryInline: return .accessoryInline
    case .accessoryCorner: return .accessoryCorner
    default: return .accessoryRectangular
    }
  }

  var body: some View {
    let interpreter = WidgetInterpreter(design: entry.design, data: entry.data)
    WidgetDrawView(draw: interpreter.draw(sizeClass))
      .frame(maxWidth: .infinity, alignment: .leading)
      .widgetURL(WatchDeepLink.url(for: .home))
      .containerBackground(.fill.tertiary, for: .widget)
  }
}

// MARK: Widgets

struct NextEventComplicationWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(
      kind: WidgetCalendarComplications.Kind.nextEvent.widgetKind, intent: CalendarComplicationIntent.self,
      provider: CalendarComplicationProvider(kind: .nextEvent)
    ) {
      CalendarComplicationView(entry: $0)
    }
    .configurationDisplayName(WatchComplicationText.text(.calNextName))
    .description(WatchComplicationText.text(.calNextDescription))
    .supportedFamilies([.accessoryRectangular, .accessoryInline])
  }
}

struct FreeUntilComplicationWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(
      kind: WidgetCalendarComplications.Kind.freeUntil.widgetKind, intent: CalendarComplicationIntent.self,
      provider: CalendarComplicationProvider(kind: .freeUntil)
    ) {
      CalendarComplicationView(entry: $0)
    }
    .configurationDisplayName(WatchComplicationText.text(.calFreeName))
    .description(WatchComplicationText.text(.calFreeDescription))
    .supportedFamilies([.accessoryRectangular, .accessoryInline])
  }
}

struct TodayComplicationWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(
      kind: WidgetCalendarComplications.Kind.today.widgetKind, intent: CalendarComplicationIntent.self,
      provider: CalendarComplicationProvider(kind: .today)
    ) {
      CalendarComplicationView(entry: $0)
    }
    .configurationDisplayName(WatchComplicationText.text(.calTodayName))
    .description(WatchComplicationText.text(.calTodayDescription))
    .supportedFamilies([.accessoryRectangular])
  }
}

struct CountdownComplicationWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(
      kind: WidgetCalendarComplications.Kind.countdown.widgetKind, intent: CalendarComplicationIntent.self,
      provider: CalendarComplicationProvider(kind: .countdown)
    ) {
      CalendarComplicationView(entry: $0)
    }
    .configurationDisplayName(WatchComplicationText.text(.calCountdownName))
    .description(WatchComplicationText.text(.calCountdownDescription))
    .supportedFamilies([.accessoryCircular, .accessoryCorner])
  }
}
