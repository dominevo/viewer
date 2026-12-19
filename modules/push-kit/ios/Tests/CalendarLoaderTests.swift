import XCTest

@testable import PushKitCore

private final class CountingHub: HTTPSending, @unchecked Sendable {
  private let lock = NSLock()
  private var _eventCalls = 0
  var eventCalls: Int { lock.withLock { _eventCalls } }
  var eventRows = ""
  var up = true

  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    guard up else { throw URLError(.notConnectedToInternet) }
    let isEvents = request.url?.path.hasSuffix("listEvents") == true
    if isEvents { lock.withLock { _eventCalls += 1 } }
    let rows =
      isEvents ? eventRows : ##"{"id":"ha:cal.family","name":"Family","color":"#FF0000","visible":true,"enabled":true}"##
    return HTTPResponse(status: 200, body: Data(#"{"result":{"data":{"json":[\#(rows)]}}}"#.utf8))
  }
}

final class CalendarLoaderTests: XCTestCase {
  private let calendar = CalendarFixture.calendar(.monday)
  private let now = CalendarFixture.date(2026, 12, 19, 10)
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com/")!, token: "tok")

  private func row(_ id: String) -> String {
    let start = CalendarFixture.date(2026, 12, 19, 18).timeIntervalSince1970 * 1000
    return #"{"id":"\#(id)","calendarId":"ha:cal.family","title":"Gym","startMs":\#(start),"endMs":\#(start + 3_600_000)}"#
  }

  private func store() throws -> (CalendarStore, URL) {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("cal-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return (CalendarStore(directory: dir), dir)
  }

  private var periods: [CalendarPeriod] { CalendarPeriods.prefetch(kind: .week, now: now, offset: 0, calendar: calendar) }

  func testThreePeriodsAreFetchedOnceAndThenServedFromTheCacheWhileFresh() async throws {
    let (store, dir) = try store()
    defer { try? FileManager.default.removeItem(at: dir) }
    let http = CountingHub()
    http.eventRows = row("e1")
    let hub = HubCalendarSource(credentials: credentials, calendar: calendar, http: http)

    let first = await CalendarLoader.load(periods: periods, hub: hub, store: store, now: now)
    XCTAssertEqual(http.eventCalls, 3)
    XCTAssertTrue(first.paired)
    XCTAssertEqual(first.cached.count, 3)

    // A tap on the arrow: the next period was prefetched, so nothing is read again within the freshness window.
    let again = await CalendarLoader.load(
      periods: Array(periods.suffix(2)), hub: hub, store: store, now: now.addingTimeInterval(60))
    XCTAssertEqual(http.eventCalls, 3)
    if case .answered(let events, _)? = again.reads[periods[2].rangeKey] { XCTAssertEqual(events.map(\.id), ["e1"]) } else { XCTFail("not served from the cache") }

    // Later than the window: read again.
    _ = await CalendarLoader.load(
      periods: [periods[1]], hub: hub, store: store, now: now.addingTimeInterval(CalendarLoader.freshFor + 1))
    XCTAssertEqual(http.eventCalls, 4)
  }

  func testAnUnreachableHubKeepsTheLastEventsAndSaysWhenTheyWereRead() async throws {
    let (store, dir) = try store()
    defer { try? FileManager.default.removeItem(at: dir) }
    let http = CountingHub()
    http.eventRows = row("e1")
    let hub = HubCalendarSource(credentials: credentials, calendar: calendar, http: http)
    _ = await CalendarLoader.load(periods: periods, hub: hub, store: store, now: now)

    http.up = false
    let later = now.addingTimeInterval(3_600)
    let load = await CalendarLoader.load(periods: periods, hub: hub, store: store, now: later)
    let current = periods[1]
    XCTAssertEqual(load.reads[current.rangeKey], .unanswered)
    let snapshot = CalendarSnapshot.make(
      config: CalendarWidgetConfig(view: .week), size: .medium, offset: 0, now: later, calendar: calendar,
      locale: CalendarFixture.it, load: load, phone: [], phoneRead: false)
    XCTAssertEqual(snapshot.events.map(\.id), ["e1"])
    XCTAssertEqual(snapshot.banner, .updatedAt(now))
    XCTAssertFalse(snapshot.offCurrent)
  }

  func testNotPairedReadsNothingAndShowsNoCachedHub() async throws {
    let (store, dir) = try store()
    defer { try? FileManager.default.removeItem(at: dir) }
    let http = CountingHub()
    let load = await CalendarLoader.load(periods: periods, hub: HubCalendarSource(credentials: nil, calendar: calendar, http: http), store: store, now: now)
    XCTAssertFalse(load.paired)
    XCTAssertEqual(http.eventCalls, 0)
    let snapshot = CalendarSnapshot.make(
      config: CalendarWidgetConfig(view: .agenda), size: .small, offset: 0, now: now, calendar: calendar,
      locale: CalendarFixture.it, load: load, phone: [], phoneRead: false)
    XCTAssertEqual(snapshot.banner, .notPaired)
    let phone = CalendarFixture.event("p", CalendarFixture.date(2026, 12, 19, 18), CalendarFixture.date(2026, 12, 19, 19), source: .phone)
    let withPhone = CalendarSnapshot.make(
      config: CalendarWidgetConfig(view: .agenda), size: .small, offset: 0, now: now, calendar: calendar,
      locale: CalendarFixture.it, load: load, phone: [phone], phoneRead: true)
    XCTAssertEqual(withPhone.banner, .none)
    XCTAssertEqual(withPhone.events.map(\.id), ["p"])
  }

  func testTheSnapshotLightsTodayOffTheCurrentPeriodAndFollowsTheSize() async throws {
    let load = CalendarLoad(calendars: [], reads: [:], cached: [:], paired: true)
    let moved = CalendarSnapshot.make(
      config: CalendarWidgetConfig(view: .month), size: .small, offset: 1, now: now, calendar: calendar,
      locale: CalendarFixture.it, load: load, phone: [], phoneRead: false)
    XCTAssertTrue(moved.offCurrent)
    XCTAssertEqual(moved.view, .agenda, "a small widget cannot draw a month")
    let large = CalendarSnapshot.make(
      config: CalendarWidgetConfig(view: .month), size: .large, offset: 0, now: now, calendar: calendar,
      locale: CalendarFixture.it, load: load, phone: [], phoneRead: false)
    XCTAssertEqual(large.view, .month)
    XCTAssertEqual(large.title, "Dicembre 2026")
    XCTAssertEqual(large.byDay.count, 35)
  }

  func testTheCeilingFlagSurvivesTheCacheAndIsServedBack() async throws {
    let (store, dir) = try store()
    defer { try? FileManager.default.removeItem(at: dir) }
    let http = CountingHub()
    http.eventRows = (0..<CalendarWire.maxEvents).map { row("e\($0)") }.joined(separator: ",")
    let hub = HubCalendarSource(credentials: credentials, calendar: calendar, http: http)
    _ = await CalendarLoader.load(periods: periods, hub: hub, store: store, now: now)
    let served = await CalendarLoader.load(periods: periods, hub: hub, store: store, now: now.addingTimeInterval(60))
    XCTAssertEqual(http.eventCalls, 3, "served from the cache")
    guard case .answered(_, let truncated)? = served.reads[periods[1].rangeKey] else { return XCTFail("not served") }
    XCTAssertTrue(truncated)
  }

  func testAHiddenCalendarIsLeftOutAndShownAgainWithoutAFetch() {
    let hidden = CalendarInfo(id: "ha:cal.family", name: "F", colorHex: "#FF0000", source: .hub, visible: false)
    let event = CalendarFixture.event("g", CalendarFixture.date(2026, 12, 19, 18), CalendarFixture.date(2026, 12, 19, 19), calendarId: "ha:cal.family")
    let key = CalendarPeriods.period(kind: .week, now: now, offset: 0, calendar: calendar).rangeKey
    func snapshot(_ info: CalendarInfo) -> CalendarSnapshot {
      let load = CalendarLoad(calendars: [info], reads: [key: .answered([event], truncated: false)], cached: [:], paired: true)
      return CalendarSnapshot.make(
        config: CalendarWidgetConfig(view: .week), size: .medium, offset: 0, now: now, calendar: calendar,
        locale: CalendarFixture.it, load: load, phone: [], phoneRead: false)
    }
    XCTAssertEqual(snapshot(hidden).events, [])
    XCTAssertEqual(snapshot(CalendarInfo(id: hidden.id, name: "F", colorHex: "#FF0000", source: .hub)).events.map(\.id), ["g"])
  }

  func testTheWeekAndMonthColumnsStartOnTheConfiguredWeekday() {
    let sunday = CalendarFixture.calendar(.sunday)
    let load = CalendarLoad(calendars: [], reads: [:], cached: [:], paired: true)
    for kind in [CalendarViewKind.week, .month] {
      let snapshot = CalendarSnapshot.make(
        config: CalendarWidgetConfig(view: kind, firstWeekday: .sunday), size: .large, offset: 0, now: now, calendar: sunday,
        locale: CalendarFixture.it, load: load, phone: [], phoneRead: false)
      XCTAssertEqual(sunday.component(.weekday, from: snapshot.period.days[0]), 1, "\(kind) starts on a Sunday")
    }
  }

  func testTheTwoAnswersOfTheHubAreNotTheSameThing() async throws {
    // An empty hub answer is "nothing scheduled" (fresh); a refusal is "unknown" until a read lands.
    let (store, dir) = try store()
    defer { try? FileManager.default.removeItem(at: dir) }
    let http = CountingHub()
    let hub = HubCalendarSource(credentials: credentials, calendar: calendar, http: http)
    let load = await CalendarLoader.load(periods: periods, hub: hub, store: store, now: now)
    let snapshot = CalendarSnapshot.make(
      config: CalendarWidgetConfig(view: .week), size: .medium, offset: 0, now: now, calendar: calendar,
      locale: CalendarFixture.it, load: load, phone: [], phoneRead: false)
    XCTAssertEqual(snapshot.events, [])
    XCTAssertEqual(snapshot.banner, .none)
  }
}
