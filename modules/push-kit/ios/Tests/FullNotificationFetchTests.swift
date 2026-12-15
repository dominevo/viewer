import XCTest

@testable import PushKitCore

final class FullNotificationFetchTests: XCTestCase {
  private let ticketValue = "tkt_ABCDEFGHIJKLMNOP-1.2"

  private func plaintext(_ fx: [String: Any]?) throws -> Data {
    var root: [String: Any] = ["tit": "T", "bdy": "B"]
    if let fx = fx { root["fx"] = fx }
    return try JSONSerialization.data(withJSONObject: root)
  }

  func testTicketIsReadFromTheSealedPart() throws {
    let ticket = try XCTUnwrap(
      FetchTicket.parse(
        sealedPlaintext: try plaintext(["u": ["https://hub.local:8443/f", "http://insecure/f", "ftp://x"], "k": ticketValue])))
    XCTAssertEqual(ticket.urls.map(\.absoluteString), ["https://hub.local:8443/f"])
    XCTAssertEqual(ticket.ticket, ticketValue)
  }

  func testNoTicketNoSlimPush() throws {
    XCTAssertNil(FetchTicket.parse(sealedPlaintext: try plaintext(nil)))
    XCTAssertNil(FetchTicket.parse(sealedPlaintext: try plaintext(["u": ["https://h/f"], "k": "short"])))
    XCTAssertNil(FetchTicket.parse(sealedPlaintext: try plaintext(["u": ["https://h/f"], "k": "bad ticket with spaces!"])))
    XCTAssertNil(FetchTicket.parse(sealedPlaintext: try plaintext(["u": ["http://h/f"], "k": ticketValue])))
  }

  private func fetcher(
    _ answers: [(Data, Int)], failFirst: Bool = false, now: @escaping () -> Date = Date.init,
    record: @escaping (URLRequest) -> Void = { _ in }
  ) -> FullNotificationFetcher {
    var remaining = answers
    return FullNotificationFetcher(
      send: { request in
        record(request)
        if failFirst && remaining.count == answers.count { remaining.removeFirst(); throw URLError(.cannotConnectToHost) }
        return remaining.isEmpty ? (Data(), 500) : remaining.removeFirst()
      }, now: now)
  }

  private func ticket(_ urls: [String]) -> FetchTicket {
    FetchTicket(urls: urls.compactMap(URL.init(string:)), ticket: ticketValue)
  }

  func testRequestCarriesTheTicketInTheBodyAndTheTokenInTheHeader() throws {
    var seen: URLRequest?
    let body = try JSONSerialization.data(withJSONObject: ["e": "SEALED"])
    let result = await0 { await self.fetcher([(body, 200)], record: { seen = $0 }).fetch(self.ticket(["https://a/f"]), token: "tok") }
    XCTAssertEqual(try result.get(), "SEALED")
    XCTAssertEqual(seen?.httpMethod, "POST")
    XCTAssertEqual(seen?.value(forHTTPHeaderField: "Authorization"), "Bearer tok")
    XCTAssertFalse(seen?.url?.absoluteString.contains(ticketValue) ?? true)
    let sent = try JSONSerialization.jsonObject(with: try XCTUnwrap(seen?.httpBody)) as? [String: String]
    XCTAssertEqual(sent, ["k": ticketValue])
  }

  func testNextAddressIsTriedWhenOneIsUnreachable() throws {
    let body = try JSONSerialization.data(withJSONObject: ["e": "SEALED"])
    let result = await0 { await self.fetcher([(Data(), 0), (body, 200)], failFirst: true).fetch(self.ticket(["https://a/f", "https://b/f"]), token: nil) }
    XCTAssertEqual(try result.get(), "SEALED")
  }

  func testARefusedTicketStopsAtOnce() {
    var calls = 0
    let result = await0 { await self.fetcher([(Data(), 410), (Data(), 200)], record: { _ in calls += 1 }).fetch(self.ticket(["https://a/f", "https://b/f"]), token: nil) }
    XCTAssertEqual(result, .failure(.refused(410)))
    XCTAssertEqual(calls, 1)
  }

  func testAnUnreadableBodyIsAFailureNotAGuess() throws {
    let big = Data(count: FullNotificationFetcher.maxResponseBytes + 1)
    for body in [Data("nope".utf8), try JSONSerialization.data(withJSONObject: ["x": 1]), big] {
      let result = await0 { await self.fetcher([(body, 200)]).fetch(self.ticket(["https://a/f"]), token: nil) }
      XCTAssertEqual(result, .failure(.badBody))
    }
  }

  func testTheBudgetEndsTheWalk() {
    var clock = Date(timeIntervalSince1970: 0)
    let result = await0 {
      await self.fetcher([(Data(), 503), (Data(), 200)], now: { defer { clock = clock.addingTimeInterval(6) }; return clock })
        .fetch(self.ticket(["https://a/f", "https://b/f", "https://c/f"]), token: nil)
    }
    guard case .failure = result else { return XCTFail("expected a failure") }
  }

  /// Runs an async body to completion from a synchronous test.
  private func await0<T>(_ body: @escaping () async -> T) -> T {
    let done = expectation(description: "done")
    var value: T?
    Task { value = await body(); done.fulfill() }
    wait(for: [done], timeout: 5)
    return value!
  }
}
