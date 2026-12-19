import XCTest

@testable import PushKitCore

final class CalendarOffsetTests: XCTestCase {
  private let calendar = CalendarFixture.calendar(.monday)
  private func at(_ h: Int, _ m: Int, _ s: Int = 0) -> Date { CalendarFixture.date(2026, 12, 19, h, m, s) }

  func testTheOffsetLapsesFiveMinutesAfterTheLastTap() {
    let state = CalendarOffsetState(offset: 2, tappedAt: at(10, 0))
    XCTAssertEqual(state.expiry(calendar: calendar), at(10, 5))
    XCTAssertEqual(state.effectiveOffset(at: at(10, 4, 59), calendar: calendar), 2)
    XCTAssertEqual(state.effectiveOffset(at: at(10, 5), calendar: calendar), 0)
    XCTAssertEqual(state.effectiveOffset(at: at(11, 0), calendar: calendar), 0)
  }

  func testTheOffsetLapsesAtMidnightEvenWhenFiveMinutesAreNotUp() {
    let state = CalendarOffsetState(offset: -1, tappedAt: at(23, 58))
    XCTAssertEqual(state.expiry(calendar: calendar), CalendarFixture.date(2026, 12, 20))
    XCTAssertEqual(state.effectiveOffset(at: at(23, 59, 59), calendar: calendar), -1)
    XCTAssertEqual(state.effectiveOffset(at: CalendarFixture.date(2026, 12, 20, 0, 0, 0), calendar: calendar), 0)
  }

  func testTheMidnightOfADstChangeDayIsTheLocalOne() {
    // 25 October 2026 has 25 hours: a tap at 23:58 still lapses at the local midnight, not 24 hours after the day began.
    let tap = CalendarFixture.date(2026, 10, 25, 23, 58)
    let state = CalendarOffsetState(offset: 1, tappedAt: tap)
    XCTAssertEqual(state.expiry(calendar: calendar), CalendarFixture.date(2026, 10, 26))
  }

  func testATapAfterTheLapseMovesFromTheCurrentPeriodNotFromWhereItWas() {
    let old = CalendarOffsetState(offset: 3, tappedAt: at(10, 0))
    let next = CalendarOffsetState.tapped(old, delta: 1, at: at(10, 30), calendar: calendar)
    XCTAssertEqual(next?.offset, 1)
    let live = CalendarOffsetState.tapped(old, delta: 1, at: at(10, 2), calendar: calendar)
    XCTAssertEqual(live?.offset, 4)
    XCTAssertEqual(live?.tappedAt, at(10, 2))
  }

  func testStepsAccumulateAndComingBackToZeroOrTodayClearsTheState() {
    let first = CalendarOffsetState.tapped(nil, delta: -1, at: at(9, 0), calendar: calendar)
    XCTAssertEqual(first?.offset, -1)
    XCTAssertNil(CalendarOffsetState.tapped(first, delta: 1, at: at(9, 1), calendar: calendar))
    XCTAssertNil(CalendarOffsetState.tapped(first, delta: nil, at: at(9, 1), calendar: calendar))
  }

  func testTheStorePersistsPerConfigurationAndReadsALapsedOffsetAsNone() throws {
    let suite = "calendar-offset-\(UUID().uuidString)"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let store = CalendarOffsetStore(defaults: defaults, servicePrefix: "t")
    store.apply(key: "week|a", delta: 1, now: at(10, 0), calendar: calendar)
    store.apply(key: "month|b", delta: -1, now: at(10, 0), calendar: calendar)
    XCTAssertEqual(store.effective(for: "week|a", now: at(10, 1), calendar: calendar)?.offset, 1)
    XCTAssertEqual(store.effective(for: "month|b", now: at(10, 1), calendar: calendar)?.offset, -1)
    XCTAssertNil(store.effective(for: "week|a", now: at(10, 5), calendar: calendar))
    store.apply(key: "week|a", delta: nil, now: at(10, 2), calendar: calendar)
    XCTAssertNil(store.state(for: "week|a"))
    XCTAssertNotNil(store.state(for: "month|b"))
  }
}
