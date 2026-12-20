import SwiftUI
import WidgetKit

/// The watch calendar complications (planning#1386). They have no renderer: each one is a preset of the widget engine
/// (`WidgetCalendarComplications`), the same calendar source the phone widget reads, drawn by the same host
/// (`WidgetDrawView`). This file holds only what is the watch's: the timeline and the family frame. They have no
/// parameters of their own: the calendars they read are the app's global choice (`LockCalendarSelection`, planning#1408),
/// which the phone sends and the watch app stores in its container.

// MARK: Timeline

struct CalendarComplicationEntry: TimelineEntry {
  let date: Date
  let design: WidgetDesign
  let data: WidgetData
}

struct CalendarComplicationProvider: TimelineProvider {
  let kind: WidgetCalendarComplications.Kind

  /// How often the hub is read again; entries inside the window need no read.
  static let refreshInterval: TimeInterval = 15 * 60

  func placeholder(in context: Context) -> CalendarComplicationEntry {
    CalendarComplicationEntry(
      date: Date(), design: WidgetCalendarComplications.design(kind, options: WidgetCalendarOptions()), data: WidgetData())
  }

  func getSnapshot(in context: Context, completion: @escaping (CalendarComplicationEntry) -> Void) {
    Task { completion(await timeline().entries[0]) }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<CalendarComplicationEntry>) -> Void) {
    Task { completion(await timeline()) }
  }

  private func timeline() async -> Timeline<CalendarComplicationEntry> {
    let now = Date()
    let selection = LockCalendarStore.appGroup()?.load() ?? .everything
    let options = selection.options(readsPhone: false)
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
    StaticConfiguration(
      kind: WidgetCalendarComplications.Kind.nextEvent.widgetKind, provider: CalendarComplicationProvider(kind: .nextEvent)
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
    StaticConfiguration(
      kind: WidgetCalendarComplications.Kind.freeUntil.widgetKind, provider: CalendarComplicationProvider(kind: .freeUntil)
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
    StaticConfiguration(
      kind: WidgetCalendarComplications.Kind.today.widgetKind, provider: CalendarComplicationProvider(kind: .today)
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
    StaticConfiguration(
      kind: WidgetCalendarComplications.Kind.countdown.widgetKind, provider: CalendarComplicationProvider(kind: .countdown)
    ) {
      CalendarComplicationView(entry: $0)
    }
    .configurationDisplayName(WatchComplicationText.text(.calCountdownName))
    .description(WatchComplicationText.text(.calCountdownDescription))
    .supportedFamilies([.accessoryCircular, .accessoryCorner])
  }
}
