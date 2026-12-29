import XCTest

@testable import PushKitCore

final class CalendarLayoutTests: XCTestCase {
  private func at(_ d: Int, _ h: Int, _ m: Int = 0) -> Date { CalendarFixture.date(2026, 12, d, h, m) }
  private func ev(_ id: String, _ start: Date, _ end: Date, allDay: Bool = false, source: CalendarSource = .hub)
    -> CalendarEventItem
  {
    CalendarFixture.event(id, start, end, allDay: allDay, source: source)
  }

  // MARK: Merge

  func testAnEmptyHubAnswerClearsWhatWasCachedWhileNoAnswerKeepsIt() {
    let cached = CalendarCachedRange(events: [ev("old", at(19, 9), at(19, 10))], updatedAt: at(19, 8))
    let phone = [ev("p", at(19, 11), at(19, 12), source: .phone)]

    let answeredEmpty = CalendarLayout.merge(hub: .answered([], truncated: false), cached: cached, phone: phone)
    XCTAssertEqual(answeredEmpty.events.map(\.id), ["p"])
    XCTAssertEqual(answeredEmpty.hub, .fresh)

    let unanswered = CalendarLayout.merge(hub: .unanswered, cached: cached, phone: phone)
    XCTAssertEqual(unanswered.events.map(\.id), ["old", "p"])
    XCTAssertEqual(unanswered.hub, .stale(at(19, 8)))
  }

  // The copy guard runs on what is DRAWN (after the selection and the hidden filter), see CalendarSnapshot.
  func testAHubEventAndItsPhoneCopyAreDrawnOnceAndTheHubOneIsKept() {
    let hub = ev("h1", at(19, 10), at(19, 11), source: .hub)
    let copy = CalendarFixture.event("p1", at(19, 10), at(19, 11), source: .phone, title: "h1", calendarId: "phone-family")
    XCTAssertEqual(CalendarLayout.withoutHubCopies([hub, copy]).map(\.key), [hub.key])
  }

  func testTwoPhoneEventsAtTheSameTimeWithDifferentTitlesAreBothKept() {
    let a = CalendarFixture.event("a", at(19, 10), at(19, 11), source: .phone, title: "Family")
    let b = CalendarFixture.event("b", at(19, 10), at(19, 11), source: .phone, title: "Waste")
    let same = CalendarFixture.event("c", at(19, 10), at(19, 11), source: .phone, title: "Family", calendarId: "c2")
    XCTAssertEqual(Set(CalendarLayout.withoutHubCopies([a, b, same]).map(\.id)), ["a", "b", "c"])
  }

  func testAPhoneEventDifferingInAllDayFlagIsNotACopy() {
    let hub = ev("h", at(19, 0), at(20, 0), allDay: true, source: .hub)
    let phone = CalendarFixture.event("p", at(19, 0), at(20, 0), allDay: false, source: .phone, title: "h")
    XCTAssertEqual(CalendarLayout.withoutHubCopies([hub, phone]).count, 2)
  }

  func testNoAnswerAndNoCacheIsUnknownNotEmpty() {
    let merged = CalendarLayout.merge(hub: .unanswered, cached: nil, phone: [])
    XCTAssertEqual(merged.events, [])
    XCTAssertEqual(merged.hub, .unknown)
  }

  func testTheTwoSourcesShareOneOrderAndSameLocalIdsDoNotCollide() {
    let hub = ev("1", at(19, 10), at(19, 11), source: .hub)
    let phone = ev("1", at(19, 9), at(19, 10), source: .phone)
    let merged = CalendarLayout.merge(hub: .answered([hub, hub], truncated: false), cached: nil, phone: [phone])
    XCTAssertEqual(merged.events.map(\.source), [.phone, .hub])
  }

  func testAllDayComesFirstThenStartThenLongerThenTitle() {
    let events = [
      ev("b-late", at(19, 18), at(19, 19)),
      ev("a-short", at(19, 9), at(19, 10)),
      ev("a-long", at(19, 9), at(19, 12)),
      ev("day", at(19, 0), at(20, 0), allDay: true),
    ]
    XCTAssertEqual(CalendarLayout.ordered(events).map(\.id), ["day", "a-long", "a-short", "b-late"])
  }

  // MARK: Days

  func testAMultiDayEventIsOnEveryDayItTouchesAndAnEventEndingAtMidnightIsNot() {
    let calendar = CalendarFixture.calendar(.monday)
    let week = CalendarPeriods.period(kind: .week, now: at(19, 12), offset: 0, calendar: CalendarFixture.calendar(.monday))
    let trip = ev("trip", at(15, 0), at(18, 0), allDay: true)
    let late = ev("late", at(16, 22), at(17, 0))
    let days = CalendarLayout.byDay([trip, late], period: week)
    XCTAssertEqual(days.map { $0.map(\.id) }, [[], ["trip"], ["trip", "late"], ["trip"], [], [], []])
  }

  // MARK: Overflow

  func testACellThatFitsShowsEverythingAndOneThatDoesNotGivesTheLastRowToTheCount() {
    let events = (1...5).map { ev("e\($0)", at(19, $0), at(19, $0 + 1)) }
    let fits = CalendarLayout.cell(Array(events.prefix(3)), capacity: 3)
    XCTAssertEqual(fits.shown.count, 3)
    XCTAssertEqual(fits.overflow, 0)

    let over = CalendarLayout.cell(events, capacity: 3)
    XCTAssertEqual(over.shown.map(\.id), ["e1", "e2"])
    XCTAssertEqual(over.overflow, 3)
    XCTAssertEqual(over.shown.count + 1, 3)

    let one = CalendarLayout.cell(events, capacity: 1)
    XCTAssertEqual(one.shown.map(\.id), ["e1"])
    XCTAssertEqual(one.overflow, 4)

    let none = CalendarLayout.cell(events, capacity: 0)
    XCTAssertEqual(none.shown, [])
    XCTAssertEqual(none.overflow, 5)
  }

  // MARK: Overlap

  func testOverlappingEventsAreSideBySideAndAFreedColumnIsReused() {
    let a = ev("a", at(19, 9), at(19, 10))
    let b = ev("b", at(19, 9, 30), at(19, 10, 30))
    let c = ev("c", at(19, 10), at(19, 11))
    let d = ev("d", at(19, 12), at(19, 13))
    let lanes = CalendarLayout.lanes([d, c, b, a])
    let byId = Dictionary(uniqueKeysWithValues: lanes.map { ($0.event.id, $0) })
    XCTAssertEqual(byId["a"]?.column, 0)
    XCTAssertEqual(byId["b"]?.column, 1)
    XCTAssertEqual(byId["c"]?.column, 0)
    XCTAssertEqual([byId["a"], byId["b"], byId["c"]].map { $0?.columns }, [2, 2, 2])
    XCTAssertEqual(byId["d"]?.column, 0)
    XCTAssertEqual(byId["d"]?.columns, 1)
  }

  func testAllDayEventsAreNotPlacedInColumns() {
    let lanes = CalendarLayout.lanes([ev("day", at(19, 0), at(20, 0), allDay: true), ev("a", at(19, 9), at(19, 10))])
    XCTAssertEqual(lanes.map(\.event.id), ["a"])
  }

  // MARK: Upcoming

  func testUpcomingSkipsWhatEndedAndKeepsWhatIsRunning() {
    let events = [
      ev("done", at(19, 8), at(19, 9)),
      ev("running", at(19, 9), at(19, 12)),
      ev("next", at(19, 18, 30), at(19, 19, 30)),
      ev("later", at(21, 8), at(21, 9)),
    ]
    XCTAssertEqual(CalendarLayout.upcoming(events, now: at(19, 10), limit: 2, calendar: CalendarFixture.calendar(.monday)).map(\.id), ["running", "next"])
  }

  /// Two all-day events later in the week took both rows of the lock screen from the appointment that is on.
  func testUpcomingGoesDayByDayAndPutsAppointmentsBeforeAllDayEvents() {
    let events = [
      ev("trip", at(18, 0), at(21, 0), allDay: true),
      ev("holiday", at(22, 0), at(23, 0), allDay: true),
      ev("birthday", at(20, 0), at(21, 0), allDay: true),
      ev("tomorrow", at(20, 9), at(20, 10)),
      ev("tonight", at(19, 20), at(19, 21)),
      ev("running", at(19, 9), at(19, 12)),
      ev("yesterday", at(18, 0), at(19, 0), allDay: true),
    ]
    let all = CalendarLayout.upcoming(events, now: at(19, 10), limit: .max, calendar: CalendarFixture.calendar(.monday)).map(\.id)
    XCTAssertEqual(all, ["running", "tonight", "trip", "tomorrow", "birthday", "holiday"])
    XCTAssertEqual(CalendarLayout.upcoming(events, now: at(19, 10), limit: 2, calendar: CalendarFixture.calendar(.monday)).map(\.id), ["running", "tonight"])
  }

  /// An appointment that began before midnight and goes on belongs to today, before the ones to come.
  func testUpcomingCountsWhatBeganYesterdayAsToday() {
    let events = [ev("next", at(19, 9), at(19, 10)), ev("night", at(18, 22), at(19, 6)), ev("day", at(19, 0), at(20, 0), allDay: true)]
    XCTAssertEqual(CalendarLayout.upcoming(events, now: at(19, 1), limit: .max, calendar: CalendarFixture.calendar(.monday)).map(\.id), ["night", "next", "day"])
  }

  // MARK: States

  func testTheBannerNamesTheStateAndAHubAnsweringNeverShowsAnUpdateTime() {
    XCTAssertEqual(CalendarBanner.resolve(paired: false, phoneRead: false, hub: .unknown), .notPaired)
    XCTAssertEqual(CalendarBanner.resolve(paired: false, phoneRead: true, hub: .unknown), .none)
    XCTAssertEqual(CalendarBanner.resolve(paired: true, phoneRead: false, hub: .stale(at(19, 8))), .updatedAt(at(19, 8)))
    XCTAssertEqual(CalendarBanner.resolve(paired: true, phoneRead: false, hub: .fresh), .none)
  }

  func testTheWordsComeFromTheCatalogInBothLanguages() {
    XCTAssertEqual(CalendarText.empty(preferredLanguages: ["it-IT"]), "Niente in programma")
    XCTAssertEqual(CalendarText.notPaired(preferredLanguages: ["it"]), "Apri Dominevo per collegare l'hub")
    XCTAssertEqual(CalendarText.empty(preferredLanguages: ["en-US"]), "Nothing scheduled")
    let calendar = CalendarFixture.calendar(.monday)
    let text = CalendarText.updatedAt(at(19, 18, 30), calendar: calendar, locale: CalendarFixture.it, preferredLanguages: ["it"])
    XCTAssertEqual(text, "aggiornato alle 18:30")
    XCTAssertEqual(CalendarText.more(3, preferredLanguages: ["en"]), "+3")
  }

  func testThePhoneAskIsMadeOnceAfterAWidgetIsPlacedAndNeverAfterHubOnly() throws {
    let suite = "calendar-ask-\(UUID().uuidString)"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let ask = CalendarAccessAsk(defaults: defaults, servicePrefix: "t")
    XCTAssertFalse(ask.shouldAsk(status: .notDetermined), "no widget placed yet")
    ask.markWidgetPlaced()
    XCTAssertTrue(ask.shouldAsk(status: .notDetermined))
    XCTAssertFalse(ask.shouldAsk(status: .granted))
    XCTAssertFalse(ask.shouldAsk(status: .denied), "denied is final: no nag")
    ask.chooseHubOnly()
    XCTAssertFalse(ask.shouldAsk(status: .notDetermined))
    XCTAssertFalse(CalendarAccessAsk.readsPhone(.denied))
    XCTAssertTrue(CalendarAccessAsk.readsPhone(.granted))
  }

  func testTheCacheKeepsTheNewestRangesAndTheStamp() {
    var file = CalendarCacheFile(slot: "abc")
    for index in 0..<(CalendarCacheFile.maxRanges + 3) {
      file = file.setting(
        CalendarCachedRange(events: [], updatedAt: Date(timeIntervalSince1970: Double(index))), for: "r\(index)")
    }
    XCTAssertEqual(file.ranges.count, CalendarCacheFile.maxRanges)
    XCTAssertNil(file.ranges["r0"])
    XCTAssertNotNil(file.ranges["r\(CalendarCacheFile.maxRanges + 2)"])
    XCTAssertEqual(file.slot, "abc")
  }

  func testTheStoreRoundTripsAndKeepsTheOtherPartOnUpdate() throws {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("cal-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: dir) }
    let store = CalendarStore(directory: dir)
    XCTAssertEqual(store.load(), CalendarCacheFile())
    store.update { var f = $0; f.slot = "hub1"; return f }
    let range = CalendarCachedRange(events: [ev("a", at(19, 9), at(19, 10))], updatedAt: at(19, 8))
    store.update { $0.setting(range, for: "k") }
    let loaded = store.load()
    XCTAssertEqual(loaded.slot, "hub1")
    XCTAssertEqual(loaded.ranges["k"], range)
  }
}
