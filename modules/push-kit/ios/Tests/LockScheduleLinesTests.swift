import Foundation
import Testing

@testable import PushKitCore

// The lock screen calendar's own two writings (planning#1729): four rows at 13 points or three at 16, every title on one
// line over the full width, today's all-day events in the last row with a count. Every other schedule draws as before.
// Neutral events.

private func row(_ time: String, _ title: String, now: Bool = false, later: Bool = false) -> DrawScheduleRow {
  DrawScheduleRow(time: time, title: title, now: now, later: later)
}

private let four = [row("now", "One", now: true), row("16:15", "Two"), row("18:30", "Three"), row("06:00", "Wed · Four", later: true)]

private func utc() -> Calendar {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = TimeZone(identifier: "UTC")!
  calendar.firstWeekday = 2
  return calendar
}

private let now = utc().startOfDay(for: Date(timeIntervalSince1970: 1_780_000_000)).addingTimeInterval(9 * 3600)

private func event(_ title: String, day: Int = 0, hour: Double, allDay: Bool = false) -> CalendarEventItem {
  let start = utc().startOfDay(for: now).addingTimeInterval(Double(day) * 86400 + hour * 3600)
  return CalendarEventItem(
    id: "\(title)-\(day)-\(hour)", calendarId: "c", source: .hub, title: title, start: start, end: start.addingTimeInterval(3600),
    allDay: allDay, colorHex: "#336699")
}

private struct Missing: Error {}

private func drawn(_ events: [CalendarEventItem], lines: ScheduleLines?, language: String = "en") throws -> DrawSchedule {
  let calendar = utc()
  let locale = Locale(identifier: language == "it" ? "it_IT" : "en_GB")
  let options = WidgetCalendarOptions(view: .agenda)
  let period = CalendarPeriods.period(kind: .agenda, now: now, offset: 0, calendar: calendar)
  let load = CalendarLoad(calendars: [], reads: [period.rangeKey: .answered(events, truncated: false)], cached: [:], paired: true)
  let snapshot = CalendarSnapshot.lockScreen(
    config: CalendarFixture.picking(.agenda), now: now, calendar: calendar, locale: locale, load: load, phone: [], phoneRead: false)
  let data = WidgetData().with(
    calendar: "cal", snapshot: snapshot, options: options, now: now, calendar: calendar, locale: locale, languages: [language])
  let design = WidgetCalendarPresets.design(id: "cal", options: options, lock: lines)
  guard case .schedule(let found) = WidgetInterpreter(design: design, data: data, locale: locale, languages: [language]).draw(.accessoryRectangular)
  else { throw Missing() }
  return found
}

/// The choice as an app or a widget extension released before the writing existed reads it.
private struct OlderSelection: Codable, Equatable {
  var hubIds: [String]
  var phoneIds: [String]
}

@Suite("Lock screen schedule lines")
struct LockScheduleLinesTests {
  @Test("compact is four rows at 13 points, large three at 16")
  func sizes() {
    #expect(ScheduleLines.compact.rows == 4 && ScheduleLines.compact.points == 13)
    #expect(ScheduleLines.large.rows == 3 && ScheduleLines.large.points == 16)
    for lines in ScheduleLines.allCases {
      let schedule = DrawSchedule.make(timed: four, allDay: [], lines: lines, today: "today")
      #expect(schedule.lines == lines && schedule.slots == lines.rows)
      #expect(schedule.timePoints == lines.points && schedule.titlePoints == lines.points)
      // The sizes do not follow the number of rows: one appointment is written as large as four.
      let one = DrawSchedule.make(timed: Array(four.prefix(1)), allDay: [], lines: lines, today: "today")
      #expect(one.slots == lines.rows && one.titlePoints == lines.points)
    }
  }

  @Test("with no all-day event every row is an appointment")
  func noAllDay() {
    #expect(DrawSchedule.make(timed: four, allDay: [], lines: .compact, today: "today").rows == four)
    #expect(DrawSchedule.make(timed: four, allDay: [], lines: .large, today: "today").rows == Array(four.prefix(3)))
  }

  @Test("the all-day events share the last row, the first by name and the others counted")
  func allDayLast() {
    let compact = DrawSchedule.make(timed: four, allDay: ["School holidays", "Paper collection", "Fair"], lines: .compact, today: "today")
    #expect(compact.rows == Array(four.prefix(3)) + [DrawScheduleRow(time: "today", title: "School holidays", more: 2)])
    let large = DrawSchedule.make(timed: four, allDay: ["School holidays"], lines: .large, today: "oggi")
    #expect(large.rows == Array(four.prefix(2)) + [DrawScheduleRow(time: "oggi", title: "School holidays")])
    // There is no second column in either writing.
    #expect(compact.side.isEmpty && large.side.isEmpty)
    let alone = DrawSchedule.make(timed: [], allDay: ["School holidays", "Fair"], lines: .compact, today: "today")
    #expect(alone.rows == [DrawScheduleRow(time: "today", title: "School holidays", more: 1)])
  }

  @Test("the time column is as wide as its widest word, the day's included")
  func timeColumn() {
    let short = DrawSchedule.make(timed: [row("9:05", "One")], allDay: [], lines: .compact, today: "today")
    let clock = DrawSchedule.make(timed: [row("16:15", "One")], allDay: [], lines: .compact, today: "today")
    #expect(short.timeWidth == clock.timeWidth)
    let twelve = DrawSchedule.make(timed: [row("12:15 PM", "One")], allDay: [], lines: .compact, today: "today")
    #expect(twelve.timeWidth > clock.timeWidth)
    let word = DrawSchedule.make(timed: [row("16:15", "One")], allDay: ["Fair"], lines: .compact, today: "aujourd\u{2019}hui")
    #expect(word.timeWidth > clock.timeWidth)
    // At the large size a twelve hour time does not take the titles' width: the column stops where the compact one does.
    let large = DrawSchedule.make(timed: [row("12:15 PM", "One")], allDay: [], lines: .large, today: "today")
    #expect(large.timeWidth <= twelve.timeWidth + 1 && large.timeWidth < 16 * 4)
  }

  @Test("a note takes a row only where no event gives way to it")
  func note() {
    let room = DrawSchedule.make(timed: Array(four.prefix(2)), allDay: ["Fair"], note: "Not read", lines: .compact, today: "today")
    #expect(room.rows.last == DrawScheduleRow(time: nil, title: "Not read") && room.rows.count == 4)
    let full = DrawSchedule.make(timed: four, allDay: ["Fair"], note: "Not read", lines: .compact, today: "today")
    #expect(full.rows.count == 4 && full.rows.allSatisfy { $0.time != nil })
  }

  @Test("the lock widget's preset writes the chosen lines, in the person's language")
  func preset() throws {
    let events = [
      event("Morning shift", hour: 8.5), event("Delivery", hour: 16.25), event("Dentist", hour: 18.5), event("Morning shift", day: 1, hour: 6),
      event("School holidays", hour: 0, allDay: true), event("Paper collection", hour: 0, allDay: true),
    ]
    let compact = try drawn(events, lines: .compact)
    #expect(compact.lines == .compact)
    #expect(compact.rows.map(\.title) == ["Morning shift", "Delivery", "Dentist", "Paper collection"])
    #expect(compact.rows.last == DrawScheduleRow(time: "today", title: "Paper collection", more: 1))
    let large = try drawn(events, lines: .large, language: "it")
    #expect(large.rows.map(\.time) == ["ora", "16:15", "oggi"])
    // An appointment on another day says its day.
    let later = try drawn([event("Morning shift", day: 1, hour: 6)], lines: .compact)
    #expect(later.rows.first?.later == true && later.rows.first?.title.hasSuffix("\u{00B7} Morning shift") == true)
    #expect(later.rows.first?.title != "\u{00B7} Morning shift")
  }

  @Test("a design that names no lines draws the two columns it always drew")
  func othersUnchanged() throws {
    let events = [event("Morning shift", hour: 8.5), event("Delivery", hour: 16.25), event("School holidays", hour: 0, allDay: true)]
    let legacy = try drawn(events, lines: nil)
    #expect(legacy.lines == nil && legacy.side == ["School holidays"] && legacy.rows.count == 2)
    #expect(legacy == DrawSchedule.make(timed: legacy.rows, allDay: ["School holidays"]))
    // The home-screen and Watch documents do not carry the word at all.
    let document = WidgetCalendarPresets.document(id: "cal", options: WidgetCalendarOptions(view: .agenda))
    #expect(!document.contains(#""lines":"compact""#) && !document.contains(#""lines":"large""#))
    // A tree that names lines this build does not know is drawn the old way, never refused.
    let tree = try JSONDecoder.widget().decode(WidgetNode.self, from: Data(#"{"kind":"schedule","of":"cal.agenda","lines":"huge"}"#.utf8))
    #expect(tree == .schedule(of: "cal.agenda", side: nil, empty: nil, lines: nil))
  }

  @Test("a stored choice without the lines reads as compact")
  func olderValue() {
    let stored = Data(#"{"hubIds":["family"],"phoneIds":["p1"]}"#.utf8)
    #expect(LockCalendarSelection.decode(stored) == LockCalendarSelection(hubIds: ["family"], phoneIds: ["p1"], lines: .compact))
    #expect(LockCalendarSelection.nothing.lines == .compact)
  }

  @Test("the lines survive a round trip, and a word this build does not know keeps the calendars")
  func roundTrip() throws {
    let large = LockCalendarSelection(hubIds: ["family"], phoneIds: [], lines: .large)
    #expect(LockCalendarSelection.decode(try JSONEncoder().encode(large)) == large)
    let unknown = Data(#"{"hubIds":["family"],"phoneIds":[],"lines":"huge"}"#.utf8)
    #expect(LockCalendarSelection.decode(unknown) == LockCalendarSelection(hubIds: ["family"], phoneIds: [], lines: .compact))
  }

  @Test("a damaged value of the lines keeps the calendars; a file without its calendars is no choice")
  func damaged() {
    for lines in ["3", "null", "true", #"["large"]"#, #"{"size":"large"}"#, #""""#, #""Large""#] {
      let stored = Data(#"{"hubIds":["family"],"phoneIds":["p1"],"lines":\#(lines)}"#.utf8)
      #expect(LockCalendarSelection.decode(stored) == LockCalendarSelection(hubIds: ["family"], phoneIds: ["p1"], lines: .compact), "\(lines)")
    }
    for file in [#"{"lines":"large"}"#, #"{"hubIds":"family","phoneIds":[],"lines":"large"}"#, #"{"hubIds":["family"],"lines":"large""#, "", "[]"] {
      #expect(LockCalendarSelection.decode(Data(file.utf8)) == .nothing, "\(file)")
    }
    #expect(LockCalendarSelection.decode(nil) == .nothing)
  }

  @Test("an older app or extension still decodes a choice that carries the lines")
  func olderReader() throws {
    let data = try JSONEncoder().encode(LockCalendarSelection(hubIds: ["family"], phoneIds: ["p1"], lines: .large))
    #expect(try JSONDecoder().decode(OlderSelection.self, from: data) == OlderSelection(hubIds: ["family"], phoneIds: ["p1"]))
  }

  @Test("the watch is sent no lines: its complications draw as before")
  func watchBody() {
    let body = LockCalendarSelection(hubIds: ["family"], phoneIds: [], lines: .large).watchBody
    #expect(Set(body.keys) == ["kind", "hubIds"])
  }
}
