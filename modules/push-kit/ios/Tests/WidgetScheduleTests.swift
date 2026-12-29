import Foundation
import Testing

@testable import PushKitCore

// The `schedule` leaf (planning#1729): what the lock screen's calendar writes, in which column and how large. Neutral events.

private func row(_ time: String, _ title: String, now: Bool = false, later: Bool = false) -> DrawScheduleRow {
  DrawScheduleRow(time: time, title: title, now: now, later: later)
}

private let today4 = [row("now", "One", now: true), row("16:15", "Two"), row("18:30", "Three"), row("06:00", "Wed · Four", later: true)]

private func utc() -> Calendar {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = TimeZone(identifier: "UTC")!
  calendar.firstWeekday = 2
  return calendar
}

private let now = utc().startOfDay(for: Date(timeIntervalSince1970: 1_780_000_000)).addingTimeInterval(9 * 3600)

private func event(_ title: String, day: Int = 0, hour: Double, hours: Double = 1, allDay: Bool = false) -> CalendarEventItem {
  let start = utc().startOfDay(for: now).addingTimeInterval(Double(day) * 86400 + hour * 3600)
  return CalendarEventItem(
    id: "\(title)-\(day)-\(hour)", calendarId: "c", source: .hub, title: title, start: start, end: start.addingTimeInterval(hours * 3600),
    allDay: allDay, colorHex: "#336699")
}

private func lock(_ read: CalendarHubRead, language: String = "en", paired: Bool = true, phone: [CalendarEventItem] = []) -> WidgetDraw {
  let calendar = utc()
  let locale = Locale(identifier: language == "it" ? "it_IT" : "en_GB")
  let options = WidgetCalendarOptions(view: .agenda)
  let period = CalendarPeriods.period(kind: .agenda, now: now, offset: 0, calendar: calendar)
  let load = CalendarLoad(calendars: [], reads: [period.rangeKey: read], cached: [:], paired: paired)
  let snapshot = CalendarSnapshot.lockScreen(
    config: CalendarFixture.picking(.agenda), now: now, calendar: calendar, locale: locale, load: load, phone: phone, phoneRead: !phone.isEmpty)
  let data = WidgetData().with(
    calendar: "cal", snapshot: snapshot, options: options, now: now, calendar: calendar, locale: locale, languages: [language])
  return WidgetInterpreter(design: WidgetCalendarPresets.design(id: "cal", options: options), data: data, locale: locale, languages: [language])
    .draw(.accessoryRectangular)
}

private func phoneEvent(_ event: CalendarEventItem) -> CalendarEventItem {
  CalendarEventItem(
    id: event.id, calendarId: "p1", source: .phone, title: event.title, start: event.start, end: event.end, allDay: event.allDay,
    colorHex: event.colorHex)
}

private func schedule(_ events: [CalendarEventItem], language: String = "en") throws -> DrawSchedule {
  guard case .schedule(let found) = lock(.answered(events, truncated: false), language: language) else { throw Missing() }
  return found
}

private struct Missing: Error {}

@Suite("Schedule leaf")
struct WidgetScheduleTests {
  @Test("the text sizes follow the rows of the longer column", arguments: [
    (4, 0, 11.0, 8.0), (3, 0, 12.5, 9.5), (2, 0, 15.0, 12.0), (1, 0, 15.0, 12.0),
    (4, 2, 11.0, 8.0), (2, 4, 11.0, 8.0), (3, 2, 12.5, 9.5), (2, 2, 13.5, 10.0), (1, 1, 13.5, 10.0),
  ])
  func sizes(timed: Int, allDay: Int, time: Double, title: Double) {
    let drawn = DrawSchedule.make(timed: (0..<timed).map { row("1\($0):00", "T") }, allDay: (0..<allDay).map { "A\($0)" })
    #expect(drawn.timePoints == time && drawn.titlePoints == title)
    #expect(drawn.slots == max(2, timed, allDay))
  }

  @Test("all-day events stand beside the timed ones; without any there is one column")
  func columns() {
    #expect(DrawSchedule.make(timed: today4, allDay: ["A", "B"]).side == ["A", "B"])
    #expect(DrawSchedule.make(timed: today4, allDay: []).side.isEmpty)
    #expect(DrawSchedule.make(timed: today4, allDay: ["1", "2", "3", "4", "5"]).side.count == 4)
    #expect(DrawSchedule.make(timed: today4 + today4, allDay: []).rows.count == 4)
  }

  @Test("a day with only all-day events is one column, then the next appointment alone")
  func onlyAllDay() {
    let next = row("06:00", "Wed · Four", later: true)
    let drawn = DrawSchedule.make(timed: [next, next], allDay: ["A", "B"])
    #expect(drawn.side.isEmpty)
    #expect(drawn.rows.map(\.title) == ["A", "B", "Wed · Four"])
    #expect(drawn.rows.map(\.time) == [nil, nil, "06:00"])
    #expect(drawn.timePoints == 12.5)
    // the appointment keeps its row however many all-day events there are
    #expect(DrawSchedule.make(timed: [next], allDay: ["1", "2", "3", "4", "5"]).rows.map(\.title) == ["1", "2", "3", "Wed · Four"])
    #expect(DrawSchedule.make(timed: [], allDay: ["1", "2", "3", "4", "5"]).rows.count == 4)
  }

  @Test("a title is thirty characters at most and never cut without an ellipsis")
  func cut() {
    let thirty = String(repeating: "a", count: 30)
    #expect(DrawSchedule.cut(thirty) == thirty)
    #expect(DrawSchedule.cut(thirty + "b") == String(repeating: "a", count: 29) + "\u{2026}")
    // no space is left before the mark
    #expect(DrawSchedule.cut("aaaaaaaaaaaaaaaaaaaaaaaaaaaa bbbbb") == String(repeating: "a", count: 28) + "\u{2026}")
    let drawn = DrawSchedule.make(timed: [row("10:00", thirty + "b")], allDay: [thirty + "b"])
    #expect(drawn.rows[0].title.count == 30 && drawn.side[0].count == 30)
  }

  @Test("two lines of a title always fit their row, on the smallest phone too")
  func rowHeight() {
    let four = DrawSchedule.make(timed: today4, allDay: [])
    #expect(four.titlePoints(rowHeight: 20) == 8)
    #expect(four.titlePoints(rowHeight: 18) * 2 * 1.194 <= 18.0001 && four.titlePoints(rowHeight: 18) > 7.5)
    #expect(DrawSchedule.make(timed: [row("10:00", "x")], allDay: []).titlePoints(rowHeight: 36) == 12)
  }

  @Test("the time column is one width for every row, wider for a twelve hour clock")
  func timeColumn() {
    #expect(DrawSchedule.make(timed: today4, allDay: []).timeWidth == 11 * 2.72)
    #expect(DrawSchedule.make(timed: [row("4:15 PM", "x")], allDay: []).timeWidth > 15 * 3.5)
  }

  @Test("the iPhone's events alone say that the hub's could not be read, where no event gives way")
  func unreadBesidePhone() throws {
    let unread = CalendarText.unread(preferredLanguages: ["it"])
    func rows(_ titles: [String], allDay: [String] = [], read: CalendarHubRead = .unanswered) throws -> [String] {
      let phone = titles.enumerated().map { phoneEvent(event($0.element, hour: 10 + Double($0.offset))) }
        + allDay.map { phoneEvent(event($0, hour: 0, hours: 24, allDay: true)) }
      guard case .schedule(let drawn) = lock(read, language: "it", phone: phone) else { throw Missing() }
      #expect(drawn.rows.filter { $0.title == unread }.allSatisfy { $0.time == nil && !$0.now })
      return drawn.rows.map(\.title)
    }
    // Whole, longer than a title may be.
    #expect(unread.count > DrawSchedule.maxTitle)
    #expect(try rows(["A"]) == ["A", unread])
    #expect(try rows(["A", "B", "C"]) == ["A", "B", "C", unread])
    #expect(try rows(["A", "B", "C", "D"]) == ["A", "B", "C", "D"])
    #expect(try rows([], allDay: ["1", "2"]) == ["1", "2", unread])
    #expect(try rows([], allDay: ["1", "2", "3", "4"]) == ["1", "2", "3", "4"])
    #expect(try rows(["A"], read: .answered([], truncated: false)) == ["A"])
  }

  @Test("the lock screen: now in the time column, the weekday before a later day's title, today's all-day events beside")
  func lockScreen() throws {
    let drawn = try schedule([
      event("Holiday", hour: 0, hours: 24, allDay: true), event("Shift", hour: 8, hours: 2), event("Delivery", hour: 16.25), event("Dentist", hour: 18.5),
      event("Early", day: 1, hour: 6), event("Left out", day: 2, hour: 6), event("Tomorrow's", day: 1, hour: 0, hours: 24, allDay: true),
    ], language: "it")
    #expect(drawn.rows.map(\.time) == ["ora", "16:15", "18:30", "06:00"])
    #expect(drawn.rows.map(\.now) == [true, false, false, false])
    #expect(drawn.rows.map(\.later) == [false, false, false, true])
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "it_IT")
    formatter.timeZone = TimeZone(identifier: "UTC")
    formatter.dateFormat = "EEE"
    #expect(drawn.rows[3].title == "\(formatter.string(from: now.addingTimeInterval(86400))) \u{00B7} Early")
    #expect(drawn.side == ["Holiday"])
  }

  @Test("no event says so, a hub that did not answer does not")
  func empty() {
    func said(_ draw: WidgetDraw) -> String? { if case .text(let text, _, _, _, _, _, _) = draw { return text } else { return nil } }
    #expect(said(lock(.answered([], truncated: false))) == "Nothing scheduled")
    #expect(said(lock(.unanswered)) == "Events could not be read")
    #expect(said(lock(.unanswered, language: "it")) == "Non è stato possibile leggere gli eventi")
    #expect(said(lock(.unanswered, paired: false)) == CalendarText.notPaired(preferredLanguages: ["en"]))
  }

  @Test("the node is written back as it was read")
  func coding() throws {
    let json = #"{"kind":"schedule","of":"cal.agenda","side":"cal.todayAllDay","empty":{"kind":"text","text":"-"}}"#
    let node = try JSONDecoder.widget().decode(WidgetNode.self, from: Data(json.utf8))
    #expect(node.count == 2)
    #expect(try JSONDecoder.widget().decode(WidgetNode.self, from: JSONEncoder().encode(node)) == node)
    #expect(node.bounded() == node)
    let bad = try JSONDecoder.widget().decode(WidgetNode.self, from: Data(#"{"kind":"schedule"}"#.utf8))
    #expect(bad == .unsupported("schedule"))
  }

  @Test("the clock moves the list at the next starts and ends of today")
  func boundaries() {
    let events = [event("Shift", hour: 8, hours: 2), event("Next", hour: 10), event("Early", day: 1, hour: 6), event("Day", hour: 0, hours: 24, allDay: true)]
    let at = CalendarLayout.boundaries(events, now: now, calendar: utc(), limit: 8)
    #expect(at == [now.addingTimeInterval(3600), now.addingTimeInterval(7200)])
    #expect(CalendarLayout.boundaries(events, now: now, calendar: utc(), limit: 1).count == 1)
  }
}
