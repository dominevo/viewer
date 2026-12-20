import XCTest

@testable import PushKitCore

enum CalendarFixture {
  static let rome = TimeZone(identifier: "Europe/Rome")!
  static let it = Locale(identifier: "it_IT")
  static let en = Locale(identifier: "en_US")

  static func calendar(_ first: CalendarFirstWeekday, locale: Locale = it) -> Calendar {
    var base = Calendar(identifier: .gregorian)
    base.timeZone = rome
    return CalendarPeriods.calendar(base: base, firstWeekday: first, locale: locale)
  }

  static func date(_ y: Int, _ m: Int, _ d: Int, _ h: Int = 0, _ min: Int = 0, _ s: Int = 0) -> Date {
    var base = Calendar(identifier: .gregorian)
    base.timeZone = rome
    return base.date(from: DateComponents(year: y, month: m, day: d, hour: h, minute: min, second: s))!
  }

  /// The hub calendar ids the fixtures draw events on, and the phone ones.
  static let hubIds = ["c", "c1", "c2", "h1", "ha:cal.family", "ha:hidden"]
  static let phoneIds = ["p1", "phone-family"]

  /// A configuration that explicitly picks every calendar of the fixtures: the pure layout specs draw events without
  /// exercising the selection, and there is no "all" in the model.
  static func picking(_ view: CalendarViewKind, firstWeekday: CalendarFirstWeekday = .auto) -> CalendarWidgetConfig {
    CalendarWidgetConfig(view: view, hubCalendarIds: hubIds, phoneCalendarIds: phoneIds, firstWeekday: firstWeekday)
  }

  static func event(
    _ id: String, _ start: Date, _ end: Date, allDay: Bool = false, source: CalendarSource = .hub, title: String? = nil,
    calendarId: String = "c1"
  ) -> CalendarEventItem {
    CalendarEventItem(
      id: id, calendarId: calendarId, source: source, title: title ?? id, start: start, end: end, allDay: allDay,
      colorHex: "#112233")
  }
}

final class CalendarPeriodTests: XCTestCase {
  private let saturday = CalendarFixture.date(2026, 12, 19, 15)

  private func period(_ kind: CalendarViewKind, _ offset: Int = 0, first: CalendarFirstWeekday = .monday, now: Date? = nil)
    -> (CalendarPeriod, Calendar)
  {
    let calendar = CalendarFixture.calendar(first)
    return (CalendarPeriods.period(kind: kind, now: now ?? saturday, offset: offset, calendar: calendar), calendar)
  }

  private func parts(_ date: Date, _ calendar: Calendar) -> [Int] {
    let c = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: date)
    return [c.year!, c.month!, c.day!, c.hour!, c.minute!]
  }

  // MARK: Week boundaries

  func testWeekStartsOnMondayWhenMondayIsFirst() {
    let (week, calendar) = period(.week)
    XCTAssertEqual(parts(week.gridStart, calendar), [2026, 12, 14, 0, 0])
    XCTAssertEqual(parts(week.gridEnd, calendar), [2026, 12, 21, 0, 0])
    XCTAssertEqual(week.days.count, 7)
  }

  func testWeekStartsOnSundayWhenSundayIsFirst() {
    let (week, calendar) = period(.week, first: .sunday)
    XCTAssertEqual(parts(week.gridStart, calendar), [2026, 12, 13, 0, 0])
    XCTAssertEqual(parts(week.gridEnd, calendar), [2026, 12, 20, 0, 0])
  }

  func testAMondayIsTheFirstDayOfItsOwnWeekAndASundayTheLastWhenMondayIsFirst() {
    let monday = CalendarFixture.date(2026, 12, 14, 9)
    let sunday = CalendarFixture.date(2026, 12, 20, 23, 59)
    let (fromMonday, calendar) = period(.week, now: monday)
    let (fromSunday, _) = period(.week, now: sunday)
    XCTAssertEqual(parts(fromMonday.gridStart, calendar), [2026, 12, 14, 0, 0])
    XCTAssertEqual(fromSunday.gridStart, fromMonday.gridStart)
  }

  func testAutoFirstWeekdayFollowsTheLocale() {
    let italian = CalendarFixture.calendar(.auto, locale: CalendarFixture.it)
    let american = CalendarFixture.calendar(.auto, locale: CalendarFixture.en)
    XCTAssertEqual(italian.firstWeekday, 2)
    XCTAssertEqual(american.firstWeekday, 1)
  }

  func testAgendaIsSevenDaysFromTodayAndStepsBySeven() {
    let (now, calendar) = period(.agenda)
    let (next, _) = period(.agenda, 1)
    XCTAssertEqual(parts(now.gridStart, calendar), [2026, 12, 19, 0, 0])
    XCTAssertEqual(parts(next.gridStart, calendar), [2026, 12, 26, 0, 0])
    XCTAssertEqual(next.days.count, 7)
  }

  // MARK: Month

  func testMonthWithLeadingAndTrailingDaysMondayFirst() {
    // December 2026 starts on a Tuesday and ends on a Thursday.
    let (month, calendar) = period(.month)
    XCTAssertEqual(parts(month.focusStart, calendar), [2026, 12, 1, 0, 0])
    XCTAssertEqual(parts(month.gridStart, calendar), [2026, 11, 30, 0, 0])
    XCTAssertEqual(parts(month.gridEnd, calendar), [2027, 1, 4, 0, 0])
    XCTAssertEqual(month.days.count, 35)
  }

  func testMonthSundayFirstShiftsTheLeadingDay() {
    let (month, calendar) = period(.month, first: .sunday)
    XCTAssertEqual(parts(month.gridStart, calendar), [2026, 11, 29, 0, 0])
    XCTAssertEqual(parts(month.gridEnd, calendar), [2027, 1, 3, 0, 0])
  }

  func testAMonthThatFillsWholeWeeksHasNoLeadingOrTrailingDays() {
    // February 2026 starts on a Sunday and has 28 days.
    let february = CalendarFixture.date(2026, 2, 10)
    let (month, calendar) = period(.month, first: .sunday, now: february)
    XCTAssertEqual(parts(month.gridStart, calendar), [2026, 2, 1, 0, 0])
    XCTAssertEqual(parts(month.gridEnd, calendar), [2026, 3, 1, 0, 0])
    XCTAssertEqual(month.days.count, 28)
  }

  func testAMonthCanNeedSixWeeks() {
    // August 2026 starts on a Saturday: Monday-first needs six rows.
    let august = CalendarFixture.date(2026, 8, 10)
    let (month, _) = period(.month, now: august)
    XCTAssertEqual(month.days.count, 42)
    XCTAssertLessThanOrEqual(month.days.count, CalendarPeriod.maxFetchDays)
  }

  func testDecemberToJanuaryRollover() {
    let (month, calendar) = period(.month, 1)
    XCTAssertEqual(parts(month.focusStart, calendar), [2027, 1, 1, 0, 0])
    XCTAssertEqual(parts(month.focusEnd, calendar), [2027, 2, 1, 0, 0])
    XCTAssertEqual(parts(month.gridStart, calendar), [2026, 12, 28, 0, 0])
    let (week, _) = period(.week, 2)
    XCTAssertEqual(parts(week.gridStart, calendar), [2026, 12, 28, 0, 0])
    XCTAssertEqual(parts(week.gridEnd, calendar), [2027, 1, 4, 0, 0])
    let (day, _) = period(.day, 13)
    XCTAssertEqual(parts(day.gridStart, calendar), [2027, 1, 1, 0, 0])
    let (back, _) = period(.month, -12)
    XCTAssertEqual(parts(back.focusStart, calendar), [2025, 12, 1, 0, 0])
  }

  // MARK: DST

  func testTheWeekOfTheAutumnClockChangeKeepsSevenLocalMidnights() {
    // Europe/Rome leaves DST on Sunday 25 October 2026: that day lasts 25 hours.
    let now = CalendarFixture.date(2026, 10, 20, 12)
    let (week, calendar) = period(.week, now: now)
    XCTAssertEqual(week.days.count, 7)
    XCTAssertEqual(week.days.map { calendar.component(.hour, from: $0) }, [0, 0, 0, 0, 0, 0, 0])
    XCTAssertEqual(parts(week.days[6], calendar), [2026, 10, 25, 0, 0])
    XCTAssertEqual(parts(week.gridEnd, calendar), [2026, 10, 26, 0, 0])
    XCTAssertEqual(week.range.duration, 7 * 86_400 + 3_600)
  }

  func testTheDayOfTheSpringClockChangeIsTwentyThreeHours() {
    let now = CalendarFixture.date(2026, 3, 29, 12)
    let (day, calendar) = period(.day, now: now)
    XCTAssertEqual(parts(day.gridStart, calendar), [2026, 3, 29, 0, 0])
    XCTAssertEqual(parts(day.gridEnd, calendar), [2026, 3, 30, 0, 0])
    XCTAssertEqual(day.range.duration, 23 * 3_600)
    let (agenda, _) = period(.agenda, now: now)
    XCTAssertEqual(parts(agenda.days[6], calendar), [2026, 4, 4, 0, 0])
  }

  // MARK: Prefetch and titles

  func testPrefetchHoldsThePreviousCurrentAndNextPeriod() {
    let calendar = CalendarFixture.calendar(.monday)
    let periods = CalendarPeriods.prefetch(kind: .week, now: saturday, offset: 2, calendar: calendar)
    XCTAssertEqual(periods.map(\.offset), [1, 2, 3])
    XCTAssertEqual(Set(periods.map(\.rangeKey)).count, 3)
  }

  func testTitles() {
    let it = CalendarFixture.it
    let (month, calendar) = period(.month)
    XCTAssertEqual(CalendarPeriods.title(month, calendar: calendar, locale: it), "Dicembre 2026")
    let (week, _) = period(.week)
    let weekTitle = CalendarPeriods.title(week, calendar: calendar, locale: it)
    XCTAssertTrue(weekTitle.hasPrefix("14 – 20"), weekTitle)
    let (crossing, _) = period(.week, 2)
    let crossingTitle = CalendarPeriods.title(crossing, calendar: calendar, locale: it)
    XCTAssertTrue(crossingTitle.hasPrefix("28 dic"), crossingTitle)
    XCTAssertTrue(crossingTitle.hasSuffix("gen"), crossingTitle)
    let (day, _) = period(.day)
    XCTAssertTrue(CalendarPeriods.title(day, calendar: calendar, locale: it).contains("19"))
  }

  // MARK: Sizes and configuration

  func testASizeDrawsOnlyItsOwnViews() {
    XCTAssertEqual(CalendarSize.small.effective(.month), .agenda)
    XCTAssertEqual(CalendarSize.small.effective(.day), .day)
    XCTAssertEqual(CalendarSize.medium.effective(.week), .week)
    XCTAssertEqual(CalendarSize.medium.effective(.month), .week)
    XCTAssertEqual(CalendarSize.large.effective(.agenda), .month)
    XCTAssertEqual(CalendarSize.large.effective(.week), .week)
  }

  func testAConfigurationKeyIgnoresTheOrderOfItsSelection() {
    let a = CalendarWidgetConfig(view: .week, hubCalendarIds: ["b", "a"])
    let b = CalendarWidgetConfig(view: .week, hubCalendarIds: ["a", "b"])
    XCTAssertEqual(a.key, b.key)
    XCTAssertNotEqual(a.key, CalendarWidgetConfig(view: .week, hubCalendarIds: ["a"]).key)
    XCTAssertNotEqual(a.key, CalendarWidgetConfig(view: .week).key)
  }

  func testTheSelectionKeepsOnlyThePickedCalendarsAndNothingFromAnEmptySource() {
    let hub = CalendarFixture.event("h", saturday, saturday.addingTimeInterval(60), source: .hub, calendarId: "h1")
    let phone = CalendarFixture.event("p", saturday, saturday.addingTimeInterval(60), source: .phone, calendarId: "p1")
    XCTAssertEqual(CalendarWidgetConfig().filter([hub, phone]), [])
    XCTAssertEqual(CalendarWidgetConfig(phoneCalendarIds: ["p1"]).filter([hub, phone]), [phone])
    XCTAssertEqual(CalendarWidgetConfig(hubCalendarIds: ["h1"], phoneCalendarIds: ["other"]).filter([hub, phone]), [hub])
    XCTAssertTrue(CalendarWidgetConfig().selectsNothing)
  }
}
