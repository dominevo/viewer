import XCTest

@testable import PushKitCore

// The read after an arrow tap (planning: widget calendar waiting less): the period SHOWN is drawn from the cache without a
// hub read when it is there (even stale), is the only one waited for when it is not, and the regular refresh reads ahead.

private final class RecordingHub: HTTPSending, @unchecked Sendable {
  private let lock = NSLock()
  private var _events = 0
  private var _lists = 0
  var eventCalls: Int { lock.withLock { _events } }
  var listCalls: Int { lock.withLock { _lists } }
  var rows = ""

  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    if request.url?.path.hasSuffix("listEvents") == true {
      lock.withLock { _events += 1 }
      return HTTPResponse(status: 200, body: Data(#"{"result":{"data":{"json":[\#(rows)]}}}"#.utf8))
    }
    lock.withLock { _lists += 1 }
    let calendar = ##"{"id":"ha:cal.family","name":"Family","color":"#FF0000","visible":true,"enabled":true}"##
    return HTTPResponse(status: 200, body: Data(#"{"result":{"data":{"json":[\#(calendar)]}}}"#.utf8))
  }
}

final class CalendarLoaderShownTests: XCTestCase {
  private let calendar = CalendarFixture.calendar(.monday)
  private let t0 = CalendarFixture.date(2026, 12, 19, 10)
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com/")!, token: "tok")

  private func row(_ id: String) -> String {
    let start = CalendarFixture.date(2026, 12, 19, 18).timeIntervalSince1970 * 1000
    return #"{"id":"\#(id)","calendarId":"ha:cal.family","title":"Meeting","startMs":\#(start),"endMs":\#(start + 3_600_000)}"#
  }

  private func store() throws -> (CalendarStore, URL) {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("cal-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return (CalendarStore(directory: dir), dir)
  }

  private func period(_ offset: Int) -> CalendarPeriod { CalendarPeriods.period(kind: .week, now: t0, offset: offset, calendar: calendar) }

  private func others(around offset: Int) -> [CalendarPeriod] {
    CalendarPeriods.readAhead(kind: .week, now: t0, offset: offset, calendar: calendar, radius: 2).filter { $0.offset != offset }
  }

  private func hub(_ http: RecordingHub) -> HubCalendarSource {
    HubCalendarSource(credentials: credentials, calendar: calendar, http: http)
  }

  func testAShownPeriodInTheCacheIsDrawnWithoutAnyHubRead() async throws {
    let (store, dir) = try store()
    defer { try? FileManager.default.removeItem(at: dir) }
    let http = RecordingHub()
    http.rows = row("e1")
    let primed = await CalendarLoader.load(
      shown: period(1), others: [], mode: .regular, hub: hub(http), store: store, now: t0)
    XCTAssertEqual(primed.stats.hub, 1)
    let before = (http.eventCalls, http.listCalls)

    // Half an hour later: older than the freshness window, and the hub would answer differently.
    http.rows = row("e2")
    let later = t0.addingTimeInterval(30 * 60)
    let load = await CalendarLoader.load(
      shown: period(1), others: others(around: 1), mode: .afterTap, hub: hub(http), store: store, now: later)

    XCTAssertEqual(http.eventCalls, before.0)
    XCTAssertEqual(http.listCalls, before.1)
    if case .answered(let events, _)? = load.reads[period(1).rangeKey] { XCTAssertEqual(events.map(\.id), ["e1"]) } else { XCTFail("the cached period was not drawn") }
    XCTAssertEqual(load.stats.hub, 0)
    XCTAssertEqual(load.stats.cache, 1)
    XCTAssertTrue(load.refreshPending, "a stale period shown from the cache is read again soon")
  }

  func testAShownPeriodNotCachedIsTheOnlyOneWaitedFor() async throws {
    let (store, dir) = try store()
    defer { try? FileManager.default.removeItem(at: dir) }
    let http = RecordingHub()
    http.rows = row("e1")
    let load = await CalendarLoader.load(
      shown: period(3), others: others(around: 3), mode: .afterTap, hub: hub(http), store: store, now: t0)
    XCTAssertEqual(http.eventCalls, 1)
    XCTAssertEqual(load.stats.hub, 1)
    XCTAssertNotNil(load.reads[period(3).rangeKey])
    XCTAssertNil(load.reads[period(4).rangeKey])
    XCTAssertTrue(load.refreshPending, "the neighbours are still to read")
  }

  func testTheRegularRefreshReadsTheShownPeriodFreshAndAheadAndNeedsNoFollowUp() async throws {
    let (store, dir) = try store()
    defer { try? FileManager.default.removeItem(at: dir) }
    let http = RecordingHub()
    http.rows = row("e1")
    _ = await CalendarLoader.load(shown: period(1), others: [], mode: .regular, hub: hub(http), store: store, now: t0)
    http.rows = row("e2")
    let later = t0.addingTimeInterval(30 * 60)
    let ahead = others(around: 1)
    let load = await CalendarLoader.load(shown: period(1), others: ahead, mode: .regular, hub: hub(http), store: store, now: later)

    if case .answered(let events, _)? = load.reads[period(1).rangeKey] { XCTAssertEqual(events.map(\.id), ["e2"]) } else { XCTFail("not read fresh") }
    XCTAssertEqual(load.stats.hub, 1 + ahead.count)
    XCTAssertFalse(load.refreshPending)
    XCTAssertGreaterThanOrEqual(load.stats.milliseconds, 0)
  }

  func testReadAheadIsBoundedByTheCache() {
    let wide = CalendarPeriods.readAhead(kind: .week, now: t0, offset: 0, calendar: calendar, radius: 50)
    XCTAssertLessThanOrEqual(wide.count, CalendarCacheFile.maxRanges / 2)
    let four = CalendarPeriods.readAhead(kind: .week, now: t0, offset: 0, calendar: calendar, radius: 2)
    XCTAssertEqual(four.map(\.offset).sorted(), [-2, -1, 0, 1, 2])
    XCTAssertGreaterThan(CalendarPeriods.readAheadRadius, 1, "more than the one neighbour each side it read before")
  }

  func testTheTapReloadIsTheOneRightAfterTheTap() {
    let state = CalendarOffsetState(offset: 1, tappedAt: t0)
    XCTAssertTrue(state.isTapReload(at: t0.addingTimeInterval(2)))
    XCTAssertFalse(state.isTapReload(at: t0.addingTimeInterval(CalendarOffsetState.tapWindow + 1)))
    XCTAssertLessThan(CalendarOffsetState.tapWindow, CalendarOffsetState.followUpDelay)
  }
}
