import Foundation

// What the watch complications ask of the calendar (planning#1386): the next event, how far the clock is from it, and
// so on. Pure and clock-injected; `WidgetCalendarGlanceSource` turns it into the fields the presets bind.

public struct CalendarGlance: Equatable, Sendable {
  public let now: Date
  /// The next event to show: a timed event that has not ended and starts today; when none is left today an all-day
  /// event of today; else the first timed one on a later day. nil: nothing is coming.
  public let next: CalendarEventItem?
  /// What a countdown counts toward: the first timed event that has not ended, on any day (an all-day event has no
  /// clock to count). nil: nothing is coming.
  public let countdown: CalendarEventItem?
  /// The timed events still to come or running today, in order.
  public let today: [CalendarEventItem]

  /// How long before a start the countdown ring begins to fill.
  public static let countdownWindow: TimeInterval = 3600

  public static func make(events: [CalendarEventItem], now: Date, calendar: Calendar) -> CalendarGlance {
    let tomorrow = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) ?? now
    let timed = CalendarLayout.ordered(events).filter { !$0.allDay && $0.end > now }
    let allDay = CalendarLayout.ordered(events).filter {
      $0.allDay && CalendarLayout.touches($0, dayStart: calendar.startOfDay(for: now), nextDay: tomorrow)
    }
    let next = timed.first { $0.start < tomorrow } ?? allDay.first ?? timed.first
    return CalendarGlance(now: now, next: next, countdown: timed.first, today: timed.filter { $0.start < tomorrow })
  }

  /// A countdown at one instant. While the event is upcoming the ring FILLS across the window before its start (empty
  /// further out) and the number is the minutes to go, or the start time when it is beyond the window; while it runs the
  /// ring EMPTIES toward its end and the number is the minutes left.
  public struct Countdown: Equatable, Sendable {
    public let fraction: Double
    /// Whole minutes counted up (a started minute counts); nil when the start is beyond the window.
    public let minutes: Int?
  }

  public func reading(of event: CalendarEventItem) -> Countdown {
    if isRunning(event) {
      let elapsed = WidgetGauge.fraction(now: now, from: event.start, to: event.end) ?? 1
      return Countdown(fraction: 1 - elapsed, minutes: Self.minutes(to: event.end, from: now))
    }
    let fraction = WidgetGauge.fraction(now: now, from: event.start.addingTimeInterval(-Self.countdownWindow), to: event.start) ?? 0
    let beyond = event.start.timeIntervalSince(now) > Self.countdownWindow
    return Countdown(fraction: fraction, minutes: beyond ? nil : Self.minutes(to: event.start, from: now))
  }

  private static func minutes(to date: Date, from now: Date) -> Int { max(Int((date.timeIntervalSince(now) / 60).rounded(.up)), 0) }

  /// The event has started and not ended.
  public func isRunning(_ event: CalendarEventItem) -> Bool { !event.allDay && event.start <= now && event.end > now }
}

public enum WidgetCalendarGlanceSource {
  /// The fields of a calendar source the complications bind: the record's header words and the `next` collection.
  public static func fields(
    glance: CalendarGlance, calendar: Calendar, locale: Locale, languages: [String]
  ) -> (record: WidgetItem, collections: [String: [WidgetItem]]) {
    func time(_ date: Date) -> String { CalendarText.time(date, calendar: calendar, locale: locale) }
    func next(_ event: CalendarEventItem) -> WidgetItem {
      let when = event.allDay ? CalendarText.allDay(preferredLanguages: languages)
        : (glance.isRunning(event) ? CalendarText.now(preferredLanguages: languages) : time(event.start))
      let range = event.allDay ? when : "\(time(event.start)) – \(time(event.end))"
      return ["title": .text(event.title), "when": .text(when), "range": .text(range), "line": .text("\(when) \(event.title)"), "color": .color(event.colorHex)]
    }
    let record: WidgetItem = [
      "nextLabel": .text(CalendarText.next(preferredLanguages: languages)),
      "todayLabel": .text(CalendarText.today(preferredLanguages: languages)),
    ]
    func countdown(_ event: CalendarEventItem) -> WidgetItem {
      let count = glance.reading(of: event)
      let value = count.minutes.map { String($0) } ?? time(event.start)
      let unit = count.minutes == nil ? "" : CalendarText.minutes(preferredLanguages: languages)
      return [
        "title": .text(event.title), "fraction": .number(count.fraction), "value": .text(value), "unit": .text(unit),
        "color": .color(event.colorHex),
      ]
    }
    return (record, [
      "next": glance.next.map { [next($0)] } ?? [],
      "countdown": glance.countdown.map { [countdown($0)] } ?? [],
      "today": glance.today.map { event in
        let when = glance.isRunning(event) ? CalendarText.now(preferredLanguages: languages) : time(event.start)
        return ["title": .text(event.title), "when": .text(when), "color": .color(event.colorHex)]
      },
    ])
  }
}
