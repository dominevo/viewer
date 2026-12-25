import CryptoKit
import XCTest

@testable import PushKitCore

private final class FakeRelay: HTTPSending, @unchecked Sendable {
  var statuses: [Int]
  private(set) var requests: [URLRequest] = []
  init(_ statuses: [Int]) { self.statuses = statuses }
  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    if request.url?.path == "/api/v1/relay/challenge" { return HTTPResponse(status: 201, body: Data(#"{"challenge":"CHAL"}"#.utf8)) }
    requests.append(request)
    if statuses.isEmpty { throw URLError(.notConnectedToInternet) }
    return HTTPResponse(status: statuses.removeFirst(), body: Data())
  }
}

final class LiveRelayTests: XCTestCase {
  private let session = LiveRelaySession(baseUrl: "https://relay.example/", relayDeviceId: "dev-1", appAttestKeyId: "KEY")
  private let activity = String(repeating: "a", count: 43)

  private func hash(_ text: String) -> String { Data(SHA256.hash(data: Data(text.utf8))).base64EncodedString() }
  private func hex(_ text: String) -> String { SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined() }

  func testEachReportIsSignedOverItsMethodPathAndExactBody() async throws {
    let cases: [(LiveReport, String, String, String)] = [
      (.startToken("ab"), "PATCH", "/api/v1/relay/devices/dev-1", #"{"liveActivityStartToken":"ab"}"#),
      (.updateToken(activity: activity, token: "cd"), "PUT", "/api/v1/relay/devices/dev-1/activities/\(activity)", #"{"token":"cd"}"#),
      (.ended(activity: activity), "DELETE", "/api/v1/relay/devices/dev-1/activities/\(activity)", ""),
    ]
    for (report, method, path, body) in cases {
      let relay = FakeRelay([200])
      var signed: [String] = []
      let client = LiveRelayClient(http: relay) { key, hash in
        signed.append("\(key) \(hash)")
        return "SIG"
      }
      let answer = await client.send(report, session: session)
      XCTAssertEqual(answer, .sent)
      let request = try XCTUnwrap(relay.requests.first)
      XCTAssertEqual(request.httpMethod, method)
      XCTAssertEqual(request.url?.absoluteString, "https://relay.example\(path)")
      XCTAssertEqual(request.httpBody.map { String(decoding: $0, as: UTF8.self) } ?? "", body)
      XCTAssertEqual(request.value(forHTTPHeaderField: "x-relay-challenge"), "CHAL")
      XCTAssertEqual(request.value(forHTTPHeaderField: "x-relay-assertion"), "SIG")
      XCTAssertEqual(signed, ["KEY \(hash("v1|assert|\(method)|\(path)|CHAL|\(hex(body))"))"])
    }
  }

  func testTriesAgainOnlyWhenItCanHelp() async {
    let busy = FakeRelay([503, 401, 200])
    var pauses: [TimeInterval] = []
    let reporter = LiveReporter(client: LiveRelayClient(http: busy) { _, _ in "SIG" }) { pauses.append($0) }
    let answer = await reporter.send(.startToken("ab"), session: session)
    XCTAssertEqual(answer, .sent)
    XCTAssertEqual(pauses, [1, 3])

    let old = FakeRelay([404, 200])
    let refused = await LiveReporter(client: LiveRelayClient(http: old) { _, _ in "SIG" }) { _ in }.send(.startToken("ab"), session: session)
    XCTAssertEqual(refused, .unsupported(404))
    XCTAssertEqual(old.requests.count, 1, "a relay without the route is not asked again")

    let silent = FakeRelay([])
    let gaveUp = await LiveReporter(client: LiveRelayClient(http: silent) { _, _ in "SIG" }) { _ in }.send(.startToken("ab"), session: session)
    XCTAssertEqual(silent.requests.count, LiveReporter.pauses.count + 1)
    if case .retry = gaveUp {} else { XCTFail("\(gaveUp)") }
  }

  func testNeverSpeaksWithoutTLS() async {
    let relay = FakeRelay([200])
    let plain = LiveRelaySession(baseUrl: "http://relay.example", relayDeviceId: "d", appAttestKeyId: "K")
    let answer = await LiveRelayClient(http: relay) { _, _ in "SIG" }.send(.startToken("ab"), session: plain)
    XCTAssertEqual(answer, .unsupported(0))
    XCTAssertTrue(relay.requests.isEmpty)
  }

  /// The relay derives the same name (`liveActivityIdOf`, vector shared with its spec).
  func testTheActivityIdIsTheRelaysOwn() {
    XCTAssertEqual(LiveActivityId.of(sealedAttributes: "YXR0cmlidXRlcw=="), "D35pKmrZJSEJZkAQwEIsHIoik8CkiydTMRuBHyFzE1Y")
  }

  func testTheLedgerForgetsAfterADayAndKnowsTheRegistration() throws {
    let defaults = try XCTUnwrap(UserDefaults(suiteName: "live-ledger-\(UUID().uuidString)"))
    let ledger = LiveSentLedger(defaults: defaults)
    let now = Date(timeIntervalSince1970: 1_798_000_000)
    let report = LiveReport.startToken("ab")
    XCTAssertFalse(ledger.holds(report, session: session, now: now))
    ledger.remember(report, session: session, now: now)
    XCTAssertTrue(ledger.holds(report, session: session, now: now.addingTimeInterval(3600)))
    XCTAssertFalse(ledger.holds(report, session: session, now: now.addingTimeInterval(25 * 3600)))
    XCTAssertFalse(ledger.holds(.startToken("cd"), session: session, now: now))
    let again = LiveRelaySession(baseUrl: session.baseUrl, relayDeviceId: "dev-2", appAttestKeyId: "KEY")
    XCTAssertFalse(ledger.holds(report, session: again, now: now), "a new registration holds nothing yet")
    let stored = "\(defaults.dictionaryRepresentation()[LiveSentLedger.key] ?? "")"
    XCTAssertFalse(stored.contains("ab\""), "a digest, not the token")
  }

  func testASessionIsKeptPerSlot() throws {
    let store = InMemorySecretStore()
    let sessions = LiveRelaySessionStore(config: LiveSeal.config, store: store)
    let slot = PushSlot.hub(key: "a")
    try sessions.write(session, slot: slot)
    XCTAssertEqual(try sessions.read(slot), session)
    XCTAssertNil(try sessions.read(.legacy))
    try sessions.clear(slot)
    XCTAssertNil(try sessions.read(slot))
  }
}
