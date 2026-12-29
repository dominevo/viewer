import Foundation
import Testing

@testable import PushKitCore

// The "Today and tomorrow" widget (planning#1732): what each day says, and what fits. Invented events and weather.

@Suite("Two days widget")
struct TwoDaysTests {
  private static let calendar: Calendar = {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "Europe/Rome")!
    return calendar
  }()
  private let now = WeatherFixture.now
  private let locale = Locale(identifier: "it_IT")

  private func date(_ day: Int, _ hour: Int = 0, _ minute: Int = 0) -> Date {
    Self.calendar.date(from: DateComponents(year: 2026, month: 12, day: day, hour: hour, minute: minute))!
  }
  private func event(_ title: String, _ start: Date, _ end: Date, allDay: Bool = false) -> CalendarEventItem {
    CalendarEventItem(id: title, calendarId: "c", source: .hub, title: title, start: start, end: end, allDay: allDay, colorHex: "#336699")
  }
  private func timed(_ title: String, _ day: Int, _ hour: Int) -> CalendarEventItem { event(title, date(day, hour), date(day, hour + 1)) }

  private func face(
    _ events: [CalendarEventItem], weather: WeatherForecast? = nil, now: Date? = nil, answered: Bool = true, paired: Bool = true,
    cachedAt: Date? = nil, hub: [String] = ["c"], phone: [CalendarEventItem] = [], locale: Locale = Locale(identifier: "it_IT")
  ) -> TwoDaysFace {
    let now = now ?? self.now
    let config = CalendarWidgetConfig.picked(view: .day, hub: hub, phone: phone.isEmpty ? [] : ["p"], firstWeekday: .auto)
    let snapshots = (0...1).map { offset -> CalendarSnapshot in
      let period = CalendarPeriods.period(kind: .day, now: now, offset: offset, calendar: Self.calendar)
      let cached = cachedAt.map { [period.rangeKey: CalendarCachedRange(events: events, updatedAt: $0)] } ?? [:]
      let load = CalendarLoad(
        calendars: [], reads: answered ? [period.rangeKey: .answered(events, truncated: false)] : [:], cached: cached, paired: paired)
      return CalendarSnapshot.make(
        config: config, size: .small, offset: offset, now: now, calendar: Self.calendar, locale: locale, load: load, phone: phone, phoneRead: !phone.isEmpty)
    }
    return TwoDaysFace.make(
      snapshots: snapshots, weather: weather, now: now, calendar: Self.calendar, locale: locale, languages: ["it"])
  }

  @Test("a day has its name, its number, its all-day titles and its appointments")
  func day() {
    let face = face([
      event("Fiera", date(14), date(19), allDay: true), timed("Dentista", 15, 14), timed("Treno", 16, 8), timed("Oltre", 17, 9),
    ])
    #expect(face.days.map(\.name) == ["Oggi \u{00B7} mar", "Domani \u{00B7} mer"])
    #expect(face.days.map(\.number) == ["15", "16"])
    #expect(face.days.map(\.isToday) == [true, false])
    #expect(face.days.map(\.link) == ["day:2026-12-15", "day:2026-12-16"])
    #expect(face.days.map { $0.allDay.map(\.title) } == [["Fiera"], ["Fiera"]])
    #expect(face.days[0].timed == [TwoDaysRow(time: "14:00", title: "Dentista", colorHex: "#336699")])
    #expect(face.days[1].timed.map(\.title) == ["Treno"])
    #expect(face.days.map(\.empty) == [nil, nil])
  }

  @Test("today drops what has ended, and what goes on through the day is written like an all-day title")
  func running() {
    let face = face([
      timed("Finito", 15, 8), event("In corso", date(15, 10), date(15, 12)), event("Viaggio", date(14, 9), date(16, 18)),
    ])
    #expect(face.days[0].timed.map(\.title) == ["In corso"])
    #expect(face.days[0].allDay.map(\.title) == ["Viaggio"])
    // It ends tomorrow at 18: no hour of a day before is written for it.
    #expect(face.days[1].allDay.map(\.title) == ["Viaggio"])
    #expect(face.days[1].timed.isEmpty)
  }

  @Test("a day nobody could read is not an empty one")
  func unread() {
    let nothing = CalendarText.empty(preferredLanguages: ["it"])
    let unread = CalendarText.unread(preferredLanguages: ["it"])
    #expect(face([]).days.map(\.empty) == [nothing, nothing])
    #expect(face([], answered: false).days.map(\.empty) == [unread, unread])
    #expect(face([], answered: false, paired: false).days[0].empty == CalendarText.notPaired(preferredLanguages: ["it"]))
    #expect(face([], hub: []).days[0].empty == CalendarText.chooseCalendars(preferredLanguages: ["it"]))
  }

  @Test("the iPhone's events alone say that the hub's could not be read")
  func unreadBesidePhone() {
    let unread = CalendarText.unread(preferredLanguages: ["it"])
    let phone = [CalendarEventItem(
      id: "p1", calendarId: "p", source: .phone, title: "Dentista", start: date(15, 14), end: date(15, 15), allDay: false, colorHex: "#336699")]
    let days = face([], answered: false, phone: phone).days
    #expect(days[0].timed.map(\.title) == ["Dentista"])
    let short = CalendarText.unreadShort(preferredLanguages: ["it"])
    #expect(days.map(\.unread) == [short, nil])
    #expect(days[0].spoken.contains(short))
    #expect(days[1].empty == unread && days[1].spoken.components(separatedBy: unread).count == 2, "an empty day says it once")
    #expect(face([], phone: phone).days.map(\.unread) == [nil, nil])
    // It comes before the age of the forecast, which says nothing of the events.
    let later = face([], weather: WeatherFixture.forecast(), now: date(15, 20), answered: false, phone: phone + phone.map {
      CalendarEventItem(id: "p2", calendarId: "p", source: .phone, title: "Cena", start: date(15, 21), end: date(15, 22), allDay: false, colorHex: $0.colorHex)
    })
    #expect(later.note == nil && later.days[0].unread == short)
  }

  @Test("the hours follow the phone's clock")
  func twelveHours() {
    let hourly: [WeatherFixture.Hour] = (0..<48).map { ($0, "cloudy", true, Double($0)) }
    let days = face([], weather: WeatherFixture.forecast(hours: hourly), locale: Locale(identifier: "en_US")).days
    #expect(days[0].hours.map { $0.label.replacingOccurrences(of: "\u{202F}", with: " ") } == ["12 PM", "3 PM", "6 PM", "9 PM"])
  }

  @Test("the last good events stay, with their age")
  func stale() {
    let face = face([timed("Dentista", 15, 14)], answered: false, cachedAt: date(15, 6))
    #expect(face.days[0].timed.map(\.title) == ["Dentista"])
    #expect(face.note == CalendarText.updatedAt(date(15, 6), calendar: Self.calendar, locale: locale, preferredLanguages: ["it"]))
  }

  @Test("the weather of each day: now and the range today, the range tomorrow")
  func weather() {
    let face = face([], weather: WeatherFixture.forecast(condition: "partly-cloudy", temperature: 7.6))
    #expect(face.days.map(\.icon) == ["cloud-sun", "cloud-rain"])
    #expect(face.days.map(\.now) == ["8\u{00B0}", nil])
    #expect(face.days.map(\.range) == ["7\u{00B0} / 9\u{00B0}", "4\u{00B0} / 7\u{00B0}"])
    #expect(face.note == nil)
  }

  @Test("no forecast leaves the weather out and says nothing about it")
  func noWeather() {
    let day = face([]).days[0]
    #expect([day.icon, day.now, day.range] == [nil, nil, nil])
    #expect(day.hours.isEmpty)
    let partial = face([], weather: WeatherFixture.forecast(temperature: nil, days: [("2026-12-15", "unknown", nil, nil)], hours: []))
    #expect(partial.days[0].icon == "cloud")
    #expect([partial.days[0].range, partial.days[0].now] == [nil, nil])
    #expect(partial.days[1].icon == nil)
  }

  @Test("an old forecast says when it was read, unless the events already say it of themselves")
  func oldWeather() {
    let later = now.addingTimeInterval(7 * 3600)
    let old = WeatherFixture.forecast()
    #expect(face([], weather: old, now: later).note?.contains("11:00") == true)
    #expect(face([timed("A", 15, 20)], weather: old, now: later, answered: false, cachedAt: date(15, 6)).note?.contains("06:00") == true)
  }

  @Test("the hours come every three: from the next one today, from nine tomorrow")
  func hours() {
    let hourly: [WeatherFixture.Hour] = (0..<48).map { ($0, "cloudy", true, Double($0)) }
    let days = face([], weather: WeatherFixture.forecast(hours: hourly)).days
    #expect(days[0].hours.map(\.label) == ["12", "15", "18", "21"])
    #expect(days[0].hours.map(\.temperature) == ["1\u{00B0}", "4\u{00B0}", "7\u{00B0}", "10\u{00B0}"])
    #expect(days[1].hours.map(\.label) == ["09", "12", "15", "18"])
    #expect(days[1].hours.first?.temperature == "22\u{00B0}")
  }

  @Test("at midnight the same read becomes the day after")
  func midnight() {
    let next = face([timed("Treno", 16, 8)], weather: WeatherFixture.forecast(), now: date(16))
    #expect(next.days.map(\.number) == ["16", "17"])
    #expect(next.days[0].timed.map(\.title) == ["Treno"])
    #expect(next.days[0].icon == "cloud-rain")
  }

  // MARK: What fits

  private func day(allDay: Int, timed: Int) -> TwoDaysDay {
    TwoDaysDay(
      isToday: true, name: "", number: "", icon: nil, now: nil, range: nil,
      allDay: (0..<allDay).map { TwoDaysRow(time: nil, title: "a\($0)", colorHex: nil) },
      timed: (0..<timed).map { TwoDaysRow(time: "09:00", title: "t\($0)", colorHex: nil) }, hours: [], empty: nil, unread: nil, link: "", spoken: "")
  }

  @Test(
    "the all-day titles leave room to the appointments, and what is left out is counted",
    arguments: [
      // all-day, timed, rows drawn at most, lines there is room for -> all-day, timed, more
      (1, 4, 3, 9, 1, 2, 2), (1, 2, 3, 9, 1, 2, 0), (3, 4, 3, 9, 1, 2, 4), (4, 0, 3, 9, 3, 0, 1), (4, 1, 4, 9, 3, 1, 1), (0, 9, 4, 9, 0, 4, 5),
      // The count takes a line of its own when the height is what limits.
      (1, 4, 3, 3, 1, 1, 3), (1, 1, 3, 2, 1, 1, 0), (1, 2, 3, 2, 1, 0, 2), (2, 2, 3, 0, 0, 0, 4),
    ])
  func fit(_ row: (Int, Int, Int, Int, Int, Int, Int)) {
    let fitted = day(allDay: row.0, timed: row.1).fitted(most: row.2, lines: row.3, counted: row.3 - 1)
    let drawn: [Int] = [fitted.allDay.count, fitted.timed.count, fitted.more]
    let wanted: [Int] = [row.4, row.5, row.6]
    #expect(drawn == wanted)
  }
}
