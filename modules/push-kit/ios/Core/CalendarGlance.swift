import Foundation

// What the watch complications ask of the calendar (planning#1386): the next event, how far the clock is from it, and
// so on. Pure and clock-injected; `WidgetCalendarGlanceSource` turns it into the fields the presets bind.

public struct CalendarGlance: Equatable, Sendable {
  public let now: Date
  /// The next event to show: a timed event that has not ended and starts today; when none is left today an all-day
  /// event of today; else the first timed one on a later day. nil: nothing is coming.
  public let next: CalendarEventItem?

  public static func make(events: [CalendarEventItem], now: Date, calendar: Calendar) -> CalendarGlance {
    let tomorrow = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) ?? now
    let timed = CalendarLayout.ordered(events).filter { !$0.allDay && $0.end > now }
    let allDay = CalendarLayout.ordered(events).filter {
      $0.allDay && CalendarLayout.touches($0, dayStart: calendar.startOfDay(for: now), nextDay: tomorrow)
    }
    let next = timed.first { $0.start < tomorrow } ?? allDay.first ?? timed.first
    return CalendarGlance(now: now, next: next)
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
    func next(_ event: CalendarEventItem) -> WidgetItem {
      let when = event.allDay ? CalendarText.allDay(preferredLanguages: languages)
        : (glance.isRunning(event) ? CalendarText.now(preferredLanguages: languages) : time(event.start))
      let range = event.allDay ? when : "\(time(event.start)) – \(time(event.end))"
      return ["title": .text(event.title), "when": .text(when), "range": .text(range), "line": .text("\(when) \(event.title)"), "color": .color(event.colorHex)]
    }
    let record: WidgetItem = ["nextLabel": .text(CalendarText.next(preferredLanguages: languages))]
    return (record, ["next": glance.next.map { [next($0)] } ?? []])
  }
}
