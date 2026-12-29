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
  /// Whether the user is in an event, and until when the state lasts.
  public let availability: Availability

  public enum Availability: Equatable, Sendable {
    /// In an event, or a chain of back-to-back or overlapping ones, until `until`.
    case busy(until: Date)
    /// Nothing running; the next timed event starts at `until`.
    case free(until: Date)
    /// Nothing running and nothing timed to come.
    case clear
  }

  /// All-day events are ignored: a birthday does not make anybody busy. Events that touch or overlap are one stretch.
  static func availability(timed: [CalendarEventItem], now: Date) -> Availability {
    guard let first = timed.first else { return .clear }
    guard first.start <= now else { return .free(until: first.start) }
    var until = first.end
    for event in timed.dropFirst() where event.start <= until { until = max(until, event.end) }
    return .busy(until: until)
  }

  /// How long before a start the countdown ring begins to fill.
  public static let countdownWindow: TimeInterval = 3600

  public static func make(events: [CalendarEventItem], now: Date, calendar: Calendar) -> CalendarGlance {
    let tomorrow = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) ?? now
    let timed = CalendarLayout.ordered(events).filter { !$0.allDay && $0.end > now }
    let allDay = CalendarLayout.ordered(events).filter {
      $0.allDay && CalendarLayout.touches($0, dayStart: calendar.startOfDay(for: now), nextDay: tomorrow)
    }
    let next = timed.first { $0.start < tomorrow } ?? allDay.first ?? timed.first
    return CalendarGlance(now: now, next: next, countdown: timed.first, today: timed.filter { $0.start < tomorrow },
      availability: availability(timed: timed, now: now))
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

  /// A year of minutes at most: past it the count says nothing, and an end out of any clock would not fit a whole number.
  private static func minutes(to date: Date, from now: Date) -> Int {
    Int(min(max((date.timeIntervalSince(now) / 60).rounded(.up), 0), 527_040))
  }

  /// The event has started and not ended.
  public func isRunning(_ event: CalendarEventItem) -> Bool { !event.allDay && event.start <= now && event.end > now }
}

public enum WidgetCalendarGlanceSource {
  /// The fields of a calendar source the complications bind: the record's header words and the `next` collection.
  public static func fields(
    glance: CalendarGlance, calendar: Calendar, locale: Locale, languages: [String]
  ) -> (record: WidgetItem, collections: [String: [WidgetItem]]) {
    func time(_ date: Date) -> String { CalendarText.time(date, calendar: calendar, locale: locale) }
    func upcoming(_ event: CalendarEventItem) -> String {
      CalendarText.upcoming(event, now: glance.now, calendar: calendar, locale: locale, preferredLanguages: languages)
    }
    func next(_ event: CalendarEventItem) -> WidgetItem {
      let when = upcoming(event)
      let startsToday = calendar.isDate(event.start, inSameDayAs: glance.now)
      let range = event.allDay ? when : "\(startsToday || glance.isRunning(event) ? time(event.start) : when) – \(time(event.end))"
      return ["title": .text(event.title), "when": .text(when), "range": .text(range), "line": .text("\(when) \(event.title)"), "color": .color(event.colorHex)]
    }
    let availability: (label: String, ink: WidgetInk) = {
      switch glance.availability {
      case .busy(let until): return (CalendarText.busyUntil(time(until), preferredLanguages: languages), .warning)
      case .free(let until): return (CalendarText.freeUntil(time(until), preferredLanguages: languages), .success)
      case .clear: return (CalendarText.free(preferredLanguages: languages), .success)
      }
    }()
    let record: WidgetItem = [
      "nextLabel": .text(CalendarText.next(preferredLanguages: languages)),
      "todayLabel": .text(CalendarText.today(preferredLanguages: languages)),
      "freeLabel": .text(availability.label), "freeInk": .ink(availability.ink),
    ]
    func countdown(_ event: CalendarEventItem) -> WidgetItem {
      let count = glance.reading(of: event)
      let value = count.minutes.map { String($0) } ?? upcoming(event)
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
