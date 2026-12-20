import Foundation

// The watch calendar complications as PRESETS of the widget engine (planning#1386): the same calendar source the phone
// widget runs on, a different layout per watch family. There is no complication renderer; a family without a tree here
// is a family the complication does not offer.

public enum WidgetCalendarComplications {
  public enum Kind: String, CaseIterable, Sendable {
    case nextEvent, countdown, today, freeUntil

    /// The WidgetKit kind of the complication.
    public var widgetKind: String {
      switch self {
      case .nextEvent: return "DominevoWatchCalendarNext"
      case .countdown: return "DominevoWatchCalendarCountdown"
      case .today: return "DominevoWatchCalendarToday"
      case .freeUntil: return "DominevoWatchCalendarFree"
      }
    }

    /// The families this complication draws.
    public var families: [WidgetSizeClass] {
      switch self {
      case .nextEvent: return [.accessoryRectangular, .accessoryInline]
      case .countdown: return [.accessoryCircular, .accessoryCorner]
      case .today: return [.accessoryRectangular]
      case .freeUntil: return [.accessoryRectangular, .accessoryInline]
      }
    }
  }

  /// How far ahead a timeline draws entries; the system reloads it by then anyway.
  public static let horizon: TimeInterval = 12 * 3600
  /// The most entries one timeline carries.
  public static let maxEntries = 72

  /// When the face changes by itself: now, and every moment an event starts or ends inside the horizon (the "next" event
  /// moves on at those instants, so each gets its own entry and nothing waits for a reload).
  public static func entryDates(_ kind: Kind, events: [CalendarEventItem], now: Date) -> [Date] {
    let limit = now.addingTimeInterval(horizon)
    let edges = events.filter { !$0.allDay }.flatMap { [$0.start, $0.end] }.filter { $0 > now && $0 <= limit }
    let ticks = kind == .countdown ? minuteTicks(events: events, now: now, limit: limit) : []
    return Array(([now] + Set(edges + ticks).sorted()).prefix(maxEntries))
  }

  /// A countdown shows whole minutes, so it gets an entry on every minute boundary of the event it counts toward: the
  /// hour before its start (the ring fills) or the rest of its run (the ring empties). The grid hangs off the start or
  /// the end, so the number on an entry is exactly the minutes to that instant.
  private static func minuteTicks(events: [CalendarEventItem], now: Date, limit: Date) -> [Date] {
    guard let target = CalendarLayout.ordered(events).first(where: { !$0.allDay && $0.end > now }) else { return [] }
    let running = target.start <= now
    let anchor = running ? target.end : target.start
    let reach = running ? anchor.timeIntervalSince(now) : CalendarGlance.countdownWindow
    let count = Int(reach / 60)
    return (0...max(count, 0)).map { anchor.addingTimeInterval(-Double($0) * 60) }.filter { $0 > now && $0 <= limit }
  }

  /// What a complication draws at `now`, from what the sources answered: the lock-screen snapshot (the next seven days,
  /// the calendars the pick selected) run through the calendar source of the engine. A hub that did not answer leaves
  /// the cached events in the load, so an offline watch keeps drawing the last ones it knew.
  public static func data(
    options: WidgetCalendarOptions, load: CalendarLoad, now: Date, calendar: Calendar, locale: Locale,
    languages: [String] = Locale.preferredLanguages
  ) -> WidgetData {
    // An empty pick (the person chose no calendar) draws no event and says where to choose, never "all".
    // The phone is never read here, so only the hub's pick matters; the one selection rule still decides what it means.
    let ids = CalendarWidgetConfig.scoped(hub: options.hub, phone: nil, whenNothingPicked: nil)
    let config =
      options.nothingSelected
      ? CalendarWidgetConfig(view: .agenda, hubCalendarIds: [], phoneCalendarIds: [], firstWeekday: options.firstWeekday)
      : CalendarWidgetConfig(view: .agenda, hubCalendarIds: ids.hub, phoneCalendarIds: ids.phone, firstWeekday: options.firstWeekday)
    let snapshot = CalendarSnapshot.lockScreen(
      config: config,
      now: now, calendar: calendar, locale: locale, load: load, phone: [], phoneRead: false)
    return WidgetData().with(calendar: "cal", snapshot: snapshot, options: options, now: now, calendar: calendar, locale: locale, languages: languages)
  }

  /// The events a load holds for the agenda period at `now`: what the entry dates are worked out from.
  public static func events(load: CalendarLoad, now: Date, calendar: Calendar) -> [CalendarEventItem] {
    let period = CalendarPeriods.period(kind: .agenda, now: now, offset: 0, calendar: calendar)
    return CalendarLayout.merge(hub: load.reads[period.rangeKey] ?? .unanswered, cached: load.cached[period.rangeKey], phone: []).events
  }

  public static func design(_ kind: Kind, options: WidgetCalendarOptions) -> WidgetDesign {
    // The preset is data this file wrote: a failure here is a bug the specs catch, never a runtime state.
    guard let design = try? JSONDecoder.widget().decode(WidgetDesign.self, from: Data(document(kind, options: options).utf8))
    else { return WidgetDesign(id: kind.rawValue, name: kind.rawValue, families: [], sources: [], sizes: [:]) }
    return design
  }

  public static func document(_ kind: Kind, options: WidgetCalendarOptions) -> String {
    let trees = trees(kind).map { "\"\($0.key.rawValue)\":\($0.value)" }.sorted().joined(separator: ",")
    return """
      {"version":2,"id":"watch-calendar-\(kind.rawValue)","name":"\(kind.rawValue)",
       "families":[\(kind.families.map { "\"\($0.rawValue)\"" }.joined(separator: ","))],
       "sources":[{"key":"cal","kind":"calendar","calendar":\(encode(options))}],
       "style":{"icon":"calendar"},"tap":"open-app","sizes":{\(trees)}}
      """
  }

  private static func encode(_ options: WidgetCalendarOptions) -> String {
    guard let data = try? JSONEncoder().encode(options), let text = String(data: data, encoding: .utf8) else { return "{}" }
    return text
  }

  private static func trees(_ kind: Kind) -> [WidgetSizeClass: String] {
    switch kind {
    case .nextEvent: return [.accessoryRectangular: nextRectangular, .accessoryInline: nextInline]
    case .countdown: return [.accessoryCircular: countdownCircular, .accessoryCorner: countdownCorner]
    case .today: return [.accessoryRectangular: todayRectangular]
    case .freeUntil: return [.accessoryRectangular: freeRectangular, .accessoryInline: freeInline]
    }
  }

  // MARK: Pieces

  private static func text(_ bind: String, size: String = "s", weight: String = "regular", ink: String = "foreground", extra: String = "") -> String {
    #"{"kind":"text","bind":"\#(bind)","size":"\#(size)","weight":"\#(weight)","ink":"\#(ink)"\#(extra)}"#
  }

  private static let shrink = #","shrink":true"#

  private static var empty: String { text("cal.emptyText", size: "xs", ink: "muted") }

  // MARK: Next event

  /// The header, then the next event: its calendar colour as a bar, the title, and the time range.
  private static var nextRectangular: String {
    """
    {"kind":"column","space":"xs","children":[
     {"kind":"row","space":"xs","align":"center","children":[
       {"kind":"icon","key":"calendar","size":"xs","ink":"primary"},
       \(text("cal.nextLabel", size: "xs", weight: "semibold", ink: "primary"))]},
     {"kind":"list","of":"cal.next","axis":"column","space":"none","limit":1,
      "item":{"kind":"row","space":"s","align":"center","children":[
        {"kind":"swatch","ink":"data","size":"l"},
        {"kind":"column","space":"none","children":[
          \(text("$.title", size: "s", weight: "semibold", extra: shrink)),
          \(text("$.range", size: "xs", ink: "muted", extra: shrink))]}]},
      "empty":\(empty)}]}
    """
  }

  // MARK: Today

  /// The header, then the next three events still to come today: the calendar colour, the start, the title.
  private static var todayRectangular: String {
    """
    {"kind":"column","space":"xs","children":[
     {"kind":"row","space":"xs","align":"center","children":[
       {"kind":"icon","key":"calendar","size":"xs","ink":"primary"},
       \(text("cal.todayLabel", size: "xs", weight: "semibold", ink: "primary"))]},
     {"kind":"list","of":"cal.today","axis":"column","space":"none","limit":3,
      "item":{"kind":"row","space":"xs","align":"center","children":[
        {"kind":"swatch","ink":"data","size":"xs"},
        \(text("$.when", size: "xs", ink: "muted")),
        \(text("$.title", size: "xs", extra: shrink))]},
      "empty":\(empty)}]}
    """
  }

  // MARK: Free until

  private static let freeInk = #","inkBind":"cal.freeInk""#

  /// "Free until 15:30" or "Busy until 16:15" in the success or warning tone, under the calendar mark.
  private static var freeRectangular: String {
    """
    {"kind":"column","space":"xs","children":[
     {"kind":"icon","key":"calendar","size":"xs","ink":"primary"},
     \(text("cal.freeLabel", size: "m", weight: "semibold", extra: freeInk + shrink))]}
    """
  }

  private static var freeInline: String { text("cal.freeLabel", extra: freeInk + shrink) }

  // MARK: Countdown

  /// A ring in the calendar colour, with the minutes left (or the start time) inside it.
  private static var countdownCircular: String {
    """
    {"kind":"list","of":"cal.countdown","axis":"column","space":"none","limit":1,
     "item":{"kind":"gauge","style":"ring","size":"l","ink":"data","bind":"$.fraction","center":
       {"kind":"column","space":"none","align":"center","children":[
         \(text("$.value", size: "m", weight: "semibold", extra: shrink)),
         \(text("$.unit", size: "xs", ink: "muted"))]}},
     "empty":\(text("cal.emptyText", size: "xs", ink: "muted"))}
    """
  }

  /// The corner has no room for a ring: the minutes and their unit.
  private static var countdownCorner: String {
    """
    {"kind":"list","of":"cal.countdown","axis":"column","space":"none","limit":1,
     "item":{"kind":"column","space":"none","align":"center","children":[
       \(text("$.value", size: "m", weight: "semibold", ink: "data", extra: shrink)),
       \(text("$.unit", size: "xs", ink: "muted"))]},
     "empty":\(text("cal.emptyText", size: "xs", ink: "muted"))}
    """
  }

  /// "15:30 Dentist", with the calendar colour in front.
  private static var nextInline: String {
    """
    {"kind":"list","of":"cal.next","axis":"row","space":"s","limit":1,
     "item":{"kind":"row","space":"xs","align":"center","children":[
       {"kind":"swatch","ink":"data","size":"xs"},
       \(text("$.line", extra: shrink))]},
     "empty":\(text("cal.emptyText"))}
    """
  }
}
