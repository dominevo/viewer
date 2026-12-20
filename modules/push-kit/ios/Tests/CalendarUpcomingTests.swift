import Foundation
import Testing

@testable import PushKitCore

// The start of an event in a list that spans days carries the day (planning#1408): next Tuesday must not read like today.

private func utc() -> Calendar {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = TimeZone(identifier: "UTC")!
  calendar.firstWeekday = 2
  return calendar
}

/// Thursday 2026-12-17, 11:30 UTC.
private let now = utc().date(from: DateComponents(year: 2026, month: 12, day: 17, hour: 11, minute: 30))!

private func event(daysAhead: Int, hour: Int, hours: Int = 1, allDay: Bool = false, title: String = "Meeting") -> CalendarEventItem {
  let start = utc().date(from: DateComponents(year: 2026, month: 12, day: 17 + daysAhead, hour: hour, minute: allDay ? 0 : 30))!
  return CalendarEventItem(
    id: "e", calendarId: "c", source: .hub, title: title, start: start, end: start.addingTimeInterval(Double(hours) * 3600),
    allDay: allDay, colorHex: "#336699")
}

private func upcoming(_ event: CalendarEventItem, _ identifier: String, _ language: String) -> String {
  CalendarText.upcoming(event, now: now, calendar: utc(), locale: Locale(identifier: identifier), preferredLanguages: [language])
}

@Suite("Calendar upcoming start")
struct CalendarUpcomingTests {
  @Test("today reads the time only, a running event reads now")
  func todayAndRunning() {
    #expect(upcoming(event(daysAhead: 0, hour: 14), "en_US", "en").hasPrefix("2:30"))
    #expect(upcoming(event(daysAhead: 0, hour: 14), "it_IT", "it") == "14:30")
    #expect(upcoming(event(daysAhead: 0, hour: 11, hours: 2), "en_US", "en") == CalendarText.now(preferredLanguages: ["en"]))
    #expect(upcoming(event(daysAhead: 0, hour: 11, hours: 2), "it_IT", "it") == CalendarText.now(preferredLanguages: ["it"]))
  }

  @Test("tomorrow, a weekday within six days, and a date beyond", arguments: [
    ("en_US", "en", "Tomorrow", "Sun", "Dec 27"), ("it_IT", "it", "Domani", "Dom", "27 dic"),
  ])
  func laterDays(identifier: String, language: String, tomorrow: String, weekday: String, date: String) {
    let clock = CalendarText.time(event(daysAhead: 1, hour: 14).start, calendar: utc(), locale: Locale(identifier: identifier))
    #expect(upcoming(event(daysAhead: 1, hour: 14), identifier, language) == "\(tomorrow) \(clock)")
    // Sunday 20 Dec: three days ahead.
    #expect(upcoming(event(daysAhead: 3, hour: 14), identifier, language) == "\(weekday) \(clock)")
    #expect(upcoming(event(daysAhead: 10, hour: 14), identifier, language) == "\(date) \(clock)")
  }

  @Test("an all-day event says the day without a time")
  func allDay() {
    #expect(upcoming(event(daysAhead: 0, hour: 0, allDay: true), "it_IT", "it") == "Tutto il giorno")
    #expect(upcoming(event(daysAhead: 1, hour: 0, allDay: true), "it_IT", "it") == "Domani")
    #expect(upcoming(event(daysAhead: 1, hour: 0, allDay: true), "en_US", "en") == "Tomorrow")
    #expect(upcoming(event(daysAhead: 3, hour: 0, allDay: true), "en_US", "en") == "Sun")
    #expect(upcoming(event(daysAhead: 10, hour: 0, allDay: true), "en_US", "en") == "Dec 27")
  }

  @Test("the lock screen rows and the complication line carry the day of a later event")
  func surfaces() {
    let calendar = utc()
    let locale = Locale(identifier: "it_IT")
    let events = [event(daysAhead: 1, hour: 9, title: "Dentist")]
    let snapshotUpcoming = WidgetCalendarSource.data(
      key: "cal", snapshot: CalendarSnapshot.lockScreen(
        config: CalendarWidgetConfig(view: .agenda), now: now, calendar: calendar, locale: locale,
        load: CalendarLoad(
          calendars: [],
          reads: [CalendarPeriods.period(kind: .agenda, now: now, offset: 0, calendar: calendar).rangeKey: .answered(events, truncated: false)],
          cached: [:], paired: true),
        phone: [], phoneRead: false),
      options: WidgetCalendarOptions(view: .agenda), now: now, calendar: calendar, locale: locale, languages: ["it"])
    #expect(snapshotUpcoming.collections["cal.upcoming"]?.first?["whenNext"] == .text("Domani 09:30"))
    #expect(snapshotUpcoming.collections["cal.upcoming"]?.first?["when"] == .text("09:30"))
    #expect(snapshotUpcoming.collections["cal.next"]?.first?["line"] == .text("Domani 09:30 Dentist"))
    #expect(snapshotUpcoming.collections["cal.next"]?.first?["range"] == .text("Domani 09:30 – 10:30"))
    #expect(snapshotUpcoming.collections["cal.countdown"]?.first?["value"] == .text("Domani 09:30"))
  }
}
