import XCTest

@testable import PushKitCore

final class LiveGrantTests: XCTestCase {
  private let grant = "https://hub.example.com/addon/pipeline-analytics/nc-action/g1?exp=1&sig=SECRETSIG"

  private func parse(_ attachments: [String]) throws -> PushPayload {
    try PushPayload.parse(userInfo: ["att": attachments, "tit": "Door"]) { _ in Data() }
  }

  func testParsesGrantKeepsImageFirstAndLive() throws {
    let payload = try parse(["IMAGE:https://hub.example.com/s.jpg", "LIVE_GRANT:\(grant)", "LIVE:https://hub.example.com/l"])
    XCTAssertEqual(payload.attachments.map(\.mediaType), ["IMAGE", "LIVE_GRANT", "LIVE"])
    XCTAssertEqual(payload.liveGrantURL?.absoluteString, grant)
    XCTAssertEqual(payload.liveURL?.absoluteString, "https://hub.example.com/l")
    XCTAssertEqual(LiveHandOver.userInfoValue(for: payload), "https://hub.example.com/l")
    // the grant is not a downloadable attachment
    XCTAssertNil(AttachmentPolicy.byteCap(mediaType: "LIVE_GRANT"))
  }

  func testGrantHttpsOnly() throws {
    XCTAssertNil(try parse(["LIVE_GRANT:http://hub.example.com/x"]).liveGrantURL)
    XCTAssertNil(try parse(["LIVE_GRANT:file:///etc/passwd"]).liveGrantURL)
    XCTAssertNil(try parse(["LIVE_GRANT:nonsense"]).liveGrantURL)
    XCTAssertNil(try parse(["IMAGE:https://hub.example.com/s.jpg"]).liveGrantURL)
  }

  func testHandOverRoundTrip() throws {
    let value = LiveHandOver.grantUserInfoValue(for: try parse(["LIVE_GRANT:\(grant)"]))
    XCTAssertEqual(value, grant)
    XCTAssertEqual(LiveHandOver.grantURL(fromUserInfo: [PushKitUserInfo.liveGrantURL: grant])?.absoluteString, grant)
    XCTAssertNil(LiveHandOver.grantURL(fromUserInfo: [PushKitUserInfo.liveGrantURL: "http://hub.example.com/x"]))
    XCTAssertNil(LiveHandOver.grantURL(fromUserInfo: [:]))
  }

  private func response(_ status: Int?, _ json: String = "") -> LiveGrant.Response {
    LiveGrant.Response(status: status, body: Data(json.utf8))
  }

  func test200BuildsFragmentUrl() {
    let out = LiveGrant.outcome(
      for: response(200, #"{"embedUrl":"https://hub.example.com/embed/live?cam=1","shareToken":"a b/c+d","expiresAt":"2026-12-12T00:00:00Z"}"#))
    XCTAssertEqual(out.liveURL?.absoluteString, "https://hub.example.com/embed/live?cam=1#t=a%20b%2Fc%2Bd")
    XCTAssertNil(out.failure)
    XCTAssertNil(out.liveURL?.query?.range(of: "a%20b"))
  }

  func test200WithBadBodyOrCleartextEmbedIsUnavailable() {
    XCTAssertEqual(LiveGrant.outcome(for: response(200, "{}")).failure, .unavailable)
    XCTAssertEqual(LiveGrant.outcome(for: response(200, "nope")).failure, .unavailable)
    XCTAssertEqual(
      LiveGrant.outcome(for: response(200, #"{"embedUrl":"http://hub.example.com/e","shareToken":"t"}"#)).failure,
      .unavailable)
  }

  func testErrorClasses() {
    let cases: [(Int, String, LiveGrant.Failure)] = [
      (404, "", .unavailable), (405, #"{"error":"method-not-allowed"}"#, .unavailable),
      (410, #"{"error":"already-used"}"#, .expired), (410, #"{"error":"expired"}"#, .expired),
      (410, #"{"error":"unknown"}"#, .expired), (409, #"{"error":"camera-gone"}"#, .unavailable),
      (409, #"{"error":"camera-disabled"}"#, .unavailable), (403, #"{"error":"no-access"}"#, .unavailable),
      (503, #"{"error":"no-public-endpoint"}"#, .unavailable), (503, #"{"error":"mint-failed"}"#, .unavailable),
    ]
    for (status, body, expected) in cases {
      let out = LiveGrant.outcome(for: response(status, body))
      XCTAssertNil(out.liveURL)
      XCTAssertEqual(out.failure, expected, "\(status) \(body)")
      XCTAssertTrue(out.logLine.contains("status=\(status)"))
    }
    XCTAssertEqual(LiveGrant.outcome(for: response(nil)).failure, .unavailable)
  }

  func testMessagesLocalised() {
    XCTAssertEqual(LiveGrant.message(for: .expired, preferredLanguages: ["en-US"]), "Live expired or already opened")
    XCTAssertEqual(LiveGrant.message(for: .unavailable, preferredLanguages: ["en-US"]), "Live unavailable")
    XCTAssertEqual(LiveGrant.message(for: .expired, preferredLanguages: ["it-IT"]), "Live scaduta o già aperta")
    XCTAssertEqual(LiveGrant.message(for: .unavailable, preferredLanguages: ["it"]), "Live non disponibile")
  }

  private struct Stub: LiveGrant.Transport {
    let result: LiveGrant.Response
    let seen: (URL, TimeInterval) -> Void
    func post(_ url: URL, timeout: TimeInterval, completion: @escaping (LiveGrant.Response) -> Void) {
      seen(url, timeout)
      completion(result)
    }
  }

  func testExchangeUsesTransportOnceWithTimeout() {
    var calls = 0
    var timeout: TimeInterval = 0
    let stub = Stub(result: response(410, #"{"error":"already-used"}"#)) { _, t in calls += 1; timeout = t }
    var outcome: LiveGrant.Outcome?
    LiveGrant.exchange(URL(string: grant)!, transport: stub) { outcome = $0 }
    XCTAssertEqual(calls, 1)
    XCTAssertEqual(timeout, 10)
    XCTAssertEqual(outcome?.failure, .expired)
  }

  func testTokenAndSignatureNeverInLogLines() {
    let token = "TOPSECRETTOKEN"
    let outcomes = [
      LiveGrant.outcome(for: response(200, #"{"embedUrl":"https://hub.example.com/e","shareToken":"\#(token)"}"#)),
      LiveGrant.outcome(for: response(410, #"{"error":"already-used"}"#)),
      LiveGrant.outcome(for: response(nil)),
      LiveGrant.outcome(for: response(500, #"{"error":"\#(grant)"}"#)),
    ]
    for out in outcomes {
      let line = PushKitLog.format(out.logLine)
      XCTAssertFalse(line.contains(token))
      XCTAssertFalse(line.contains("SECRETSIG"))
      XCTAssertFalse(out.logLine.contains(token))
    }
  }

  func testRedirectIsUnavailable() {
    for status in [301, 302, 307, 308] {
      let out = LiveGrant.outcome(for: response(status, ""))
      XCTAssertNil(out.liveURL)
      XCTAssertEqual(out.failure, .unavailable)
    }
  }

  func testLivePresentMeansGrantNotExchanged() {
    var gate = LiveGrantGate()
    XCTAssertFalse(gate.show(id: "a", hasLiveURL: true, hasGrant: true))
    XCTAssertFalse(gate.show(id: "b", hasLiveURL: false, hasGrant: false))
    XCTAssertTrue(gate.show(id: "c", hasLiveURL: false, hasGrant: true))
  }

  func testAtMostOneExchangePerNotificationId() {
    var gate = LiveGrantGate()
    XCTAssertTrue(gate.show(id: "a", hasLiveURL: false, hasGrant: true))
    XCTAssertFalse(gate.show(id: "a", hasLiveURL: false, hasGrant: true))
    // a reused controller showing another notification exchanges its own grant
    XCTAssertTrue(gate.show(id: "b", hasLiveURL: false, hasGrant: true))
    XCTAssertFalse(gate.show(id: "a", hasLiveURL: false, hasGrant: true))
  }

  func testLateAnswerForAnotherNotificationIsDropped() {
    var gate = LiveGrantGate()
    _ = gate.show(id: "a", hasLiveURL: false, hasGrant: true)
    XCTAssertTrue(gate.isCurrent("a"))
    _ = gate.show(id: "b", hasLiveURL: false, hasGrant: true)
    XCTAssertFalse(gate.isCurrent("a"))
    XCTAssertTrue(gate.isCurrent("b"))
  }
}
