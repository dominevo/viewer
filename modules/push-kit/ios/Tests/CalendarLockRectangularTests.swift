import Foundation
import Testing

@testable import PushKitCore

// The lock screen's rectangular calendar: the next event big, its span and relative start, the one after it on one line,
// and "+N more today". Neutral events only.

private func utc() -> Calendar {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = TimeZone(identifier: "UTC")!
  calendar.firstWeekday = 2
  return calendar
}

private let locale = Locale(identifier: "en_GB")
private let now = utc().startOfDay(for: Date(timeIntervalSince1970: 1_780_000_000)).addingTimeInterval(9 * 3600)

private func event(
  _ title: String, day: Int = 0, hour: Double, hours: Double = 1, allDay: Bool = false
) -> CalendarEventItem {
  let start = utc().startOfDay(for: now).addingTimeInterval(Double(day) * 86400 + hour * 3600)
  return CalendarEventItem(
    id: "\(title)-\(day)-\(hour)", calendarId: "c", source: .hub, title: title, start: start, end: start.addingTimeInterval(hours * 3600),
    allDay: allDay, colorHex: "#336699")
}

private func words(_ draw: WidgetDraw) -> [String] {
  func flat(_ draw: WidgetDraw) -> [WidgetDraw] {
    switch draw {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [draw] + children.flatMap(flat)
    case .slot(_, let child): return flat(child)
    case .button(_, _, let child): return [draw] + flat(child)
    default: return [draw]
    }
  }
  return flat(draw).compactMap { if case .text(let value, _, _, _, _, _, _) = $0 { return value } else { return nil } }
}

private func lock(_ events: [CalendarEventItem], languages: [String] = ["en"]) -> (WidgetDraw, WidgetData) {
  let calendar = utc()
  let options = WidgetCalendarOptions(view: .agenda)
  let design = WidgetCalendarPresets.design(id: "cal", options: options)
  let period = CalendarPeriods.period(kind: .agenda, now: now, offset: 0, calendar: calendar)
  let load = CalendarLoad(calendars: [], reads: [period.rangeKey: .answered(events, truncated: false)], cached: [:], paired: true)
  let snapshot = CalendarSnapshot.lockScreen(
    config: CalendarFixture.picking(.agenda), now: now, calendar: calendar, locale: locale, load: load, phone: [], phoneRead: false)
  let data = WidgetData().with(
    calendar: "cal", snapshot: snapshot, options: options, now: now, calendar: calendar, locale: locale, languages: languages)
  return (WidgetInterpreter(design: design, data: data, locale: locale, languages: languages).draw(.accessoryRectangular), data)
}

@Suite("Calendar lock screen rectangular")
struct CalendarLockRectangularTests {
  @Test("the span of a timed event uses an en dash, an all-day event says so")
  func range() {
    let timed = event("Meeting", hour: 10)
    #expect(CalendarText.range(timed, calendar: utc(), locale: Locale(identifier: "it_IT"), preferredLanguages: ["it"]) == "10:00\u{2013}11:00")
    #expect(CalendarText.range(event("Room 2", hour: 0, allDay: true), calendar: utc(), locale: locale, preferredLanguages: ["en"]) == "All day")
    #expect(CalendarText.range(event("Room 2", hour: 0, allDay: true), calendar: utc(), locale: locale, preferredLanguages: ["it"]) == "Tutto il giorno")
  }

  @Test("the compact line leads with the time, the all-day word, or the weekday (and time) of another day")
  func compact() {
    func line(_ item: CalendarEventItem, _ identifier: String, _ language: String) -> String {
      CalendarText.compact(item, now: now, calendar: utc(), locale: Locale(identifier: identifier), preferredLanguages: [language])
    }
    #expect(line(event("Dentist", hour: 15.5), "it_IT", "it") == "15:30 Dentist")
    #expect(line(event("Dentist", hour: 0, allDay: true), "it_IT", "it") == "Tutto il giorno Dentist")
    #expect(line(event("Dentist", hour: 0, allDay: true), "en_GB", "en") == "All day Dentist")
    let tuesday = CalendarText.weekdaySymbol(event("x", day: 3, hour: 0).start, calendar: utc(), locale: Locale(identifier: "en_GB"), short: false)
    #expect(line(event("Dentist", day: 3, hour: 15.5), "en_GB", "en") == "\(tuesday) 15:30 Dentist")
    #expect(line(event("Dentist", day: 3, hour: 0, allDay: true), "en_GB", "en") == "\(tuesday) Dentist")
    let giorno = CalendarText.weekdaySymbol(event("x", day: 3, hour: 0).start, calendar: utc(), locale: Locale(identifier: "it_IT"), short: false)
    #expect(line(event("Dentist", day: 3, hour: 15.5), "it_IT", "it") == "\(giorno) 15:30 Dentist")
  }

  @Test("the second line: the span, a countdown or now only when it helps, the day word first on another day")
  func detail() {
    func line(_ item: CalendarEventItem, _ identifier: String = "en_GB", _ language: String = "en") -> String {
      CalendarText.detail(item, now: now, calendar: utc(), locale: Locale(identifier: identifier), preferredLanguages: [language])
    }
    let dash = "\u{2013}"
    let dot = "\u{00B7}"
    #expect(line(event("Meeting", hour: 8.5)) == "08:30\(dash)09:30 \(dot) now")
    #expect(line(event("Meeting", hour: 9.5)) == "09:30\(dash)10:30 \(dot) in 30 min")
    #expect(line(event("Meeting", hour: 9.5), "it_IT", "it") == "09:30\(dash)10:30 \(dot) tra 30 min")
    #expect(line(event("Meeting", hour: 10)) == "10:00\(dash)11:00")
    #expect(line(event("Room 2", hour: 0, allDay: true)) == "All day")
    #expect(line(event("Meeting", day: 1, hour: 10)) == "Tomorrow 10:00\(dash)11:00")
    #expect(line(event("Meeting", day: 1, hour: 10), "it_IT", "it") == "Domani 10:00\(dash)11:00")
    #expect(line(event("Room 2", day: 1, hour: 0, allDay: true), "it_IT", "it") == "Domani \(dot) Tutto il giorno")
    let weekday = CalendarText.weekdaySymbol(event("x", day: 3, hour: 0).start, calendar: utc(), locale: Locale(identifier: "en_GB"), short: false)
    #expect(line(event("Meeting", day: 3, hour: 10)) == "\(weekday) 10:00\(dash)11:00")
  }

  @Test("+N more today: nothing left out hides it, three left out say +3")
  func remaining() {
    let two = [event("Meeting", hour: 10), event("Dentist", hour: 15.5)]
    let (_, none) = lock(two)
    #expect(none.records["cal"]?["moreToday"] == .flag(false))
    let five = two + [event("Room 2", hour: 16), event("Room 2", hour: 17), event("Room 2", hour: 18)]
    let (_, many) = lock(five)
    #expect(many.records["cal"]?["moreToday"] == .flag(true))
    #expect(many.records["cal"]?["moreTodayText"] == .text("+3 more today"))
    // an event of another day is not "today"
    let (_, other) = lock(two + [event("Room 2", day: 1, hour: 9)])
    #expect(other.records["cal"]?["moreToday"] == .flag(false))
    let (_, italian) = lock(five, languages: ["it"])
    #expect(italian.records["cal"]?["moreTodayText"] == .text("+3 altri oggi"))
  }

  @Test("the tree binds the next event, the one after it and the count to their fields")
  func tree() throws {
    let five = [
      event("Meeting", hour: 10), event("Dentist", hour: 15.5), event("Room 2", hour: 16), event("Room 2", hour: 17), event("Room 2", hour: 18),
    ]
    let (draw, data) = lock(five)
    #expect(data.collections["cal.first"]?.count == 1 && data.collections["cal.second"]?.count == 1)
    let shown = words(draw)
    #expect(shown == ["Meeting", "10:00\u{2013}11:00", "15:30 Dentist", "+3 more today"])
    // the count is hidden when nothing is left out
    #expect(!words(lock(Array(five.prefix(2))).0).contains { $0.contains("more today") })
    // the empty state is unchanged
    #expect(words(lock([]).0) == [CalendarText.empty(preferredLanguages: ["en"])])
    // a single event leaves the second line out
    #expect(words(lock([event("Meeting", hour: 10)]).0) == ["Meeting", "10:00\u{2013}11:00"])
  }

  @Test("the preset document stays inside the engine's bounds")
  func bounds() throws {
    let json = WidgetCalendarPresets.document(id: "cal", options: WidgetCalendarOptions(view: .agenda))
    let state = WidgetDecodeGuard()
    let decoder = JSONDecoder()
    decoder.userInfo[.widgetGuard] = state
    _ = try decoder.decode(WidgetDesign.self, from: Data(json.utf8))
    #expect(state.refused == 0)
  }
}
