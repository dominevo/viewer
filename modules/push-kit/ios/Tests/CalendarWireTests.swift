import XCTest

@testable import PushKitCore

private final class ScriptedCalendarHub: HTTPSending, @unchecked Sendable {
  private(set) var requests: [URLRequest] = []
  let response: HTTPResponse?
  init(_ response: HTTPResponse?) { self.response = response }
  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    requests.append(request)
    guard let response else { throw URLError(.notConnectedToInternet) }
    return response
  }
}

final class CalendarWireTests: XCTestCase {
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com/")!, token: "tok")
  private let calendar = CalendarFixture.calendar(.monday)
  private let december = DateInterval(start: CalendarFixture.date(2026, 11, 30), end: CalendarFixture.date(2027, 1, 4))

  private func body(_ rows: String) -> Data { Data(#"{"result":{"data":{"json":[\#(rows)]}}}"#.utf8) }

  private let hubCalendars = [
    CalendarInfo(id: "ha:cal.family", name: "Family", colorHex: "#FF0000", source: .hub)
  ]

  private func eventRow(_ id: String, start: Double, end: Double, allDay: Bool = false, calendarId: String = "ha:cal.family")
    -> String
  {
    #"{"id":"\#(id)","calendarId":"\#(calendarId)","title":"T \#(id)","startMs":\#(start),"endMs":\#(end),"allDay":\#(allDay)}"#
  }

  // MARK: Requests

  func testTheCapPathIsOneConstantAndTheBearerTravelsInTheHeaderOnly() throws {
    let request = try XCTUnwrap(CalendarWire.eventsRequest(range: december, credentials: credentials, calendar: calendar))
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertEqual(request.url?.path, "/trpc/\(CalendarWire.capPath).listEvents")
    XCTAssertEqual(CalendarWire.capPath, "calendarsRead")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer tok")
    let query = try XCTUnwrap(request.url?.query?.removingPercentEncoding)
    XCTAssertTrue(query.hasPrefix(#"input={"json":{"endMs":"#), query)
    XCTAssertFalse(request.url?.absoluteString.contains("tok") ?? true)
    let list = try XCTUnwrap(CalendarWire.calendarsRequest(credentials: credentials))
    XCTAssertEqual(list.url?.path, "/trpc/calendarsRead.listCalendars")
    XCTAssertNil(list.url?.query)
  }

  func testARangeOverSixtyTwoDaysAndAClearEndpointAreRefused() {
    let long = DateInterval(start: CalendarFixture.date(2026, 11, 1), end: CalendarFixture.date(2027, 1, 3))
    XCTAssertNil(CalendarWire.eventsRequest(range: long, credentials: credentials, calendar: calendar))
    let exactly = DateInterval(start: CalendarFixture.date(2026, 11, 1), end: CalendarFixture.date(2027, 1, 2))
    XCTAssertNotNil(CalendarWire.eventsRequest(range: exactly, credentials: credentials, calendar: calendar))
    let clear = ApiCredentials(endpoint: URL(string: "http://hub.example.com/")!, token: "tok")
    XCTAssertNil(CalendarWire.eventsRequest(range: december, credentials: clear, calendar: calendar))
    XCTAssertNil(CalendarWire.calendarsRequest(credentials: clear))
  }

  // MARK: Decoding

  func testCalendarsKeepTheirColourAndListHiddenOnesAsNotVisible() {
    let rows = """
      {"id":"a","name":"A","color":"#00ff00","visible":true,"enabled":true},
      {"id":"b","name":"B","color":"#0000FF","visible":false,"enabled":true},
      {"id":"c","name":"C","color":"red","visible":true,"enabled":true},
      {"id":"d","name":"D","color":"#123456","enabled":false},
      {"broken":1}
      """
    let decoded = CalendarWire.decodeCalendars(status: 200, body: body(rows))
    XCTAssertEqual(decoded?.map(\.id), ["a", "b", "c", "d"])
    XCTAssertEqual(decoded?.map(\.visible), [true, false, true, false])
    XCTAssertEqual(decoded?.map(\.colorHex), ["#00FF00", "#0000FF", CalendarWire.fallbackColor, "#123456"])
    XCTAssertNil(CalendarWire.decodeCalendars(status: 403, body: body("")))
    XCTAssertNil(CalendarWire.decodeCalendars(status: 200, body: Data("nope".utf8)))
  }

  func testAnAnswerWithNoEventIsAnsweredAndARefusalIsNot() {
    XCTAssertEqual(
      CalendarWire.decodeEvents(status: 200, body: body(""), calendars: hubCalendars, calendar: calendar),
      .answered([], truncated: false))
    XCTAssertEqual(
      CalendarWire.decodeEvents(status: 403, body: body(""), calendars: hubCalendars, calendar: calendar), .unanswered)
    XCTAssertEqual(
      CalendarWire.decodeEvents(status: 200, body: Data("{}".utf8), calendars: hubCalendars, calendar: calendar), .unanswered)
  }

  func testEventsTakeTheColourOfTheirCalendarAndAnUnlistedCalendarIsDropped() throws {
    let start = CalendarFixture.date(2026, 12, 19, 18, 30).timeIntervalSince1970 * 1000
    let rows = [
      eventRow("1", start: start, end: start + 3_600_000),
      eventRow("2", start: start, end: start + 3_600_000, calendarId: "ha:hidden"),
      #"{"id":"bad"}"#,
    ].joined(separator: ",")
    let read = CalendarWire.decodeEvents(status: 200, body: body(rows), calendars: hubCalendars, calendar: calendar)
    guard case .answered(let events, let truncated) = read else { return XCTFail("not answered") }
    XCTAssertFalse(truncated)
    XCTAssertEqual(events.map(\.id), ["1"])
    XCTAssertEqual(events[0].colorHex, "#FF0000")
    XCTAssertEqual(events[0].source, .hub)
    XCTAssertEqual(events[0].start, CalendarFixture.date(2026, 12, 19, 18, 30))
    XCTAssertEqual(events[0].end, CalendarFixture.date(2026, 12, 19, 19, 30))
  }

  func testTheEventsOfAHiddenCalendarAreKeptSoUnhidingItShowsThemAtOnce() throws {
    let start = CalendarFixture.date(2026, 12, 19, 18, 30).timeIntervalSince1970 * 1000
    let listed = [CalendarInfo(id: "ha:hidden", name: "H", colorHex: "#00FF00", source: .hub, visible: false)]
    let rows = eventRow("1", start: start, end: start + 3_600_000, calendarId: "ha:hidden")
    let read = CalendarWire.decodeEvents(status: 200, body: body(rows), calendars: listed, calendar: calendar)
    guard case .answered(let events, _) = read else { return XCTFail("not answered") }
    XCTAssertEqual(events.map(\.id), ["1"])
  }

  func testAnAllDayEventIsReadAsLocalDatesNotAsUtcInstants() throws {
    // 25 December as the hub sends it: UTC midnight to UTC midnight of the day after (RFC 5545 exclusive end).
    let utcStart = 1_798_156_800_000.0  // 2026-12-25T00:00:00Z
    let rows = eventRow("xmas", start: utcStart, end: utcStart + 86_400_000, allDay: true)
    let read = CalendarWire.decodeEvents(status: 200, body: body(rows), calendars: nil, calendar: calendar)
    guard case .answered(let events, _) = read else { return XCTFail("not answered") }
    XCTAssertEqual(events[0].start, CalendarFixture.date(2026, 12, 25))
    XCTAssertEqual(events[0].end, CalendarFixture.date(2026, 12, 26))
    XCTAssertEqual(events[0].colorHex, CalendarWire.fallbackColor)
    // A zero-length all-day span is widened to one day.
    let span = CalendarWire.localSpan(startMs: utcStart, endMs: utcStart, allDay: true, calendar: calendar)
    XCTAssertEqual(span.end, CalendarFixture.date(2026, 12, 26))
  }

  func testAFullPageMayBeCut() {
    let rows = (0..<CalendarWire.maxEvents).map { eventRow("e\($0)", start: 1_000, end: 2_000) }.joined(separator: ",")
    let read = CalendarWire.decodeEvents(status: 200, body: body(rows), calendars: nil, calendar: calendar)
    guard case .answered(let events, let truncated) = read else { return XCTFail("not answered") }
    XCTAssertEqual(events.count, CalendarWire.maxEvents)
    XCTAssertTrue(truncated)
  }

  // MARK: Source

  func testAnUnreachableHubAndNoCredentialAreUnansweredNotEmpty() async {
    let down = HubCalendarSource(credentials: credentials, calendar: calendar, http: ScriptedCalendarHub(nil))
    let none = HubCalendarSource(credentials: nil, calendar: calendar, http: ScriptedCalendarHub(nil))
    let downRead = await down.events(range: december, calendars: nil)
    let noneRead = await none.events(range: december, calendars: nil)
    let downCalendars = await down.calendars()
    XCTAssertEqual(downRead, .unanswered)
    XCTAssertEqual(noneRead, .unanswered)
    XCTAssertNil(downCalendars)
    XCTAssertFalse(none.isPaired)
  }

  func testAnExpiredCredentialIsNeverSent() async {
    let hub = ScriptedCalendarHub(HTTPResponse(status: 200, body: body("")))
    let expired = ApiCredentials(
      endpoint: URL(string: "https://hub.example.com/")!, token: "tok", expiresAt: Date(timeIntervalSince1970: 1))
    let source = HubCalendarSource(credentials: expired, calendar: calendar, http: hub)
    let read = await source.events(range: december, calendars: nil)
    XCTAssertEqual(read, .unanswered)
    XCTAssertTrue(hub.requests.isEmpty)
  }

  func testAnAnsweringHubIsRead() async {
    let hub = ScriptedCalendarHub(HTTPResponse(status: 200, body: body("")))
    let source = HubCalendarSource(credentials: credentials, calendar: calendar, http: hub)
    let read = await source.events(range: december, calendars: hubCalendars)
    XCTAssertEqual(read, .answered([], truncated: false))
    XCTAssertEqual(hub.requests.count, 1)
  }
}
