import XCTest

@testable import PushKitCore

final class LiveGrantTests: XCTestCase {
  private let ref = "dlv_AbCdEfGhIjKlMnOpQrStUv"
  private lazy var path = "live/\(ref)"
  private let credentials = ApiCredentials(
    endpoint: URL(string: "https://hub.example.com/")!, token: "DEVICE-TOKEN", expiresAt: Date(timeIntervalSince1970: 2_000_000_000))

  private func parse(_ attachments: [String]) throws -> PushPayload {
    try PushPayload.parse(userInfo: ["att": attachments, "tit": "Door"]) { _ in Data() }
  }

  // MARK: parse

  func testParsesGrantPathKeepsImageFirstAndLive() throws {
    let payload = try parse(["IMAGE:artifact:art_still", "LIVE_GRANT:\(path)", "LIVE:https://hub.example.com/l"])
    XCTAssertEqual(payload.attachments.map(\.mediaType), ["IMAGE", "LIVE_GRANT", "LIVE"])
    XCTAssertEqual(payload.liveGrantPath, path)
    XCTAssertEqual(payload.liveURL?.absoluteString, "https://hub.example.com/l")
    XCTAssertEqual(LiveHandOver.userInfoValue(for: payload), "https://hub.example.com/l")
    XCTAssertNil(AttachmentPolicy.byteCap(mediaType: "LIVE_GRANT"))
  }

  func testOnlyALiveCameraDeliveryPathIsAGrant() throws {
    for bad in [
      "https://hub.example.com/addon/pipeline-analytics/nc-action/g1?exp=1&sig=S", "live", "live/7", "live/7/\(ref)",
      "live/rule-1:trk-1:tgt-1", "live/\(ref)/extra", "media/\(ref)", "/live/\(ref)", "live/../\(ref)", "live/\(ref)?x=1",
      "live//\(ref)", "live/dlv_short", "live/DLV_AbCdEfGhIjKlMnOpQrStUv",
    ] {
      XCTAssertNil(try parse(["LIVE_GRANT:\(bad)"]).liveGrantPath, bad)
    }
    XCTAssertNil(try parse(["IMAGE:artifact:art_still"]).liveGrantPath)
  }

  func testHandOverRoundTrip() throws {
    let value = LiveHandOver.grantUserInfoValue(for: try parse(["LIVE_GRANT:\(path)"]))
    XCTAssertEqual(value, path)
    XCTAssertEqual(LiveHandOver.grantPath(fromUserInfo: [PushKitUserInfo.liveGrantPath: path]), path)
    XCTAssertNil(LiveHandOver.grantPath(fromUserInfo: [PushKitUserInfo.liveGrantPath: "https://hub.example.com/x"]))
    XCTAssertNil(LiveHandOver.grantPath(fromUserInfo: [:]))
  }

  // MARK: request

  func testRequestIsAGetWithTheBearerAndNothingSecretInTheURL() throws {
    let request = try XCTUnwrap(LiveGrant.request(path: path, credentials: credentials))
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example.com/addon/pipeline-analytics/live/\(ref)")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
    XCTAssertFalse(request.url?.absoluteString.contains("DEVICE-TOKEN") ?? true)
    XCTAssertNil(request.url?.query)
  }

  func testRequestRefusesAClearEndpointAndABadPath() {
    let clear = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T")
    XCTAssertNil(LiveGrant.request(path: path, credentials: clear))
    XCTAssertNil(LiveGrant.request(path: "live/7/\(ref)", credentials: credentials))
  }

  // MARK: answers

  private func response(_ status: Int?, _ json: String = "") -> LiveGrant.Response {
    LiveGrant.Response(status: status, body: Data(json.utf8))
  }

  func testTheHubsLiveAnswerShapeIsDecodedAndTheOldShareTokenFieldIsNot() {
    let hub = #"{"deviceId":101,"talk":true,"token":"LIVE-TOKEN","expiresAt":1797069600000,"embedUrl":"https://hub.example.com/viewer/dominevo/embed/index.html?mode=grid&v=1&devices=101&chrome=watch","hubBase":"https://hub.example.com","liveTransport":"hls","hls":{"sessionPath":"x","profile":"auto"}}"#
    let out = LiveGrant.outcome(for: response(200, hub))
    XCTAssertEqual(out.liveURL?.fragment, "t=LIVE-TOKEN")
    XCTAssertEqual(out.pass?.deviceID, 101)
    XCTAssertEqual(out.pass?.hubBase.absoluteString, "https://hub.example.com")
    XCTAssertEqual(out.pass?.expiresAt, Date(timeIntervalSince1970: 1_797_069_600))
    let old = #"{"embedUrl":"https://hub.example.com/e","shareToken":"T","hubBase":"https://hub.example.com","deviceId":101}"#
    XCTAssertEqual(LiveGrant.outcome(for: response(200, old)).failure, .unavailable)
  }

  private func liveAnswer(_ extra: String) -> String {
    #"{"deviceId":101,"talk":false,"token":"LIVE-TOKEN","expiresAt":1797069600000,"embedUrl":"https://hub.example.com/viewer/dominevo/embed/index.html?devices=101","hubBase":"https://hub.example.com"\#(extra)}"#
  }

  func testAnHlsAnswerCarriesItsOfferOnTheOutcomeAndThePassAndKeepsThePage() {
    let offer = LiveHls.Offer(sessionPath: "/addon/stream-broker/live-hls/101/session", profile: "low")
    let out = LiveGrant.outcome(
      for: response(200, liveAnswer(#","liveTransport":"hls","hls":{"sessionPath":"/addon/stream-broker/live-hls/101/session","profile":"low"}"#)))
    XCTAssertEqual(out.transport, .hls(offer))
    XCTAssertEqual(out.pass?.hls, offer)
    XCTAssertEqual(out.liveURL?.fragment, "t=LIVE-TOKEN")
    // A second look answers from the keychain: the offer is still there.
    XCTAssertEqual(LiveGrant.Outcome.cached(try! XCTUnwrap(out.pass)).transport, .hls(offer))
  }

  func testAnAnswerWithoutHlsIsExactlyTodaysOutcome() {
    for extra in ["", #","liveTransport":"webrtc""#] {
      let out = LiveGrant.outcome(for: response(200, liveAnswer(extra)))
      XCTAssertEqual(out.transport, .page(skipped: nil), extra)
      XCTAssertNil(out.pass?.hls)
      XCTAssertEqual(out.liveURL?.fragment, "t=LIVE-TOKEN")
      XCTAssertEqual(out.logLine, "live grant exchanged: status=200")
    }
  }

  func testAnHlsAnswerThatCannotBeFollowedStillOpensThePageAndSaysWhy() {
    let foreign = LiveGrant.outcome(
      for: response(200, liveAnswer(#","liveTransport":"hls","hls":{"sessionPath":"/addon/stream-broker/live-hls/999/session","profile":"low"}"#)))
    XCTAssertEqual(foreign.transport, .page(skipped: "bad-offer"))
    XCTAssertNil(foreign.pass?.hls)
    XCTAssertNotNil(foreign.liveURL)
    let shapeless = LiveGrant.outcome(for: response(200, liveAnswer(#","liveTransport":"hls","hls":7"#)))
    XCTAssertEqual(shapeless.transport, .page(skipped: "bad-offer"))
    XCTAssertNotNil(shapeless.liveURL)
  }

  func testAPassWrittenBeforeHlsExistedStillReads() throws {
    let old = #"{"shareToken":"T","embedURL":"https://hub.example.com/e","expiresAt":2000,"hubBase":"https://hub.example.com","deviceID":101}"#
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .secondsSince1970
    let pass = try decoder.decode(LivePass.self, from: Data(old.utf8))
    XCTAssertNil(pass.hls)
    XCTAssertEqual(LiveGrant.Outcome.cached(pass).transport, .page(skipped: nil))
  }

  func test200BuildsFragmentUrl() {
    let out = LiveGrant.outcome(
      for: response(200, #"{"embedUrl":"https://hub.example.com/embed/live?cam=1","token":"a b/c+d","expiresAt":1797069600000}"#))
    XCTAssertEqual(out.liveURL?.absoluteString, "https://hub.example.com/embed/live?cam=1#t=a%20b%2Fc%2Bd")
    XCTAssertNil(out.failure)
    XCTAssertNil(out.liveURL?.query?.range(of: "a%20b"))
  }

  func test200WithBadBodyOrCleartextEmbedIsUnavailable() {
    XCTAssertEqual(LiveGrant.outcome(for: response(200, "{}")).failure, .unavailable)
    XCTAssertEqual(LiveGrant.outcome(for: response(200, "nope")).failure, .unavailable)
    XCTAssertEqual(
      LiveGrant.outcome(for: response(200, #"{"embedUrl":"http://hub.example.com/e","token":"t"}"#)).failure,
      .unavailable)
  }

  func testRefusalMapsToTheStateTheViewShows() {
    let cases: [(Int, String, LiveGrant.Failure)] = [
      (404, #"{"reason":"unknown"}"#, .gone), (404, #"{"reason":"expired"}"#, .gone), (410, #"{"reason":"expired"}"#, .gone),
      (401, #"{"reason":"revoked"}"#, .unavailable), (401, #"{"reason":"rotated"}"#, .unavailable),
      (403, #"{"reason":"not-owner"}"#, .unavailable), (403, #"{"reason":"no-access"}"#, .unavailable),
      (409, #"{"reason":"camera-gone"}"#, .unavailable), (409, #"{"reason":"camera-disabled"}"#, .unavailable),
      (503, #"{"reason":"unavailable"}"#, .unavailable), (503, #"{"reason":"no-public-endpoint"}"#, .unavailable),
      (503, #"{"reason":"mint-failed"}"#, .unavailable), (405, "", .unavailable),
    ]
    for (status, body, expected) in cases {
      let out = LiveGrant.outcome(for: response(status, body))
      XCTAssertNil(out.liveURL)
      XCTAssertEqual(out.failure, expected, "\(status) \(body)")
      XCTAssertTrue(out.logLine.contains("status=\(status)"))
    }
    XCTAssertEqual(LiveGrant.outcome(for: response(nil)).failure, .unavailable)
  }

  func testA401LogsItsReason() {
    for reason in ["revoked", "rotated", "expired", "scope"] {
      let out = LiveGrant.outcome(for: response(401, #"{"reason":"\#(reason)"}"#))
      XCTAssertTrue(out.logLine.contains("reason=credential-\(reason)"), out.logLine)
    }
    XCTAssertTrue(LiveGrant.outcome(for: response(401, "<html>")).logLine.contains("credential-unknown"))
  }

  func testMessagesLocalised() {
    XCTAssertEqual(LiveGrant.message(for: .gone, preferredLanguages: ["en-US"]), "Live no longer available")
    XCTAssertEqual(LiveGrant.message(for: .unavailable, preferredLanguages: ["en-US"]), "Live unavailable")
    XCTAssertEqual(LiveGrant.message(for: .gone, preferredLanguages: ["it-IT"]), "Live non più disponibile")
    XCTAssertEqual(LiveGrant.message(for: .unavailable, preferredLanguages: ["it"]), "Live non disponibile")
  }

  private final class Stub: LiveGrant.Transport {
    let result: LiveGrant.Response
    var requests: [URLRequest] = []
    init(_ result: LiveGrant.Response) { self.result = result }
    func get(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
      requests.append(request)
      completion(result)
    }
  }

  func testExchangeSendsTheRequestOnce() throws {
    let stub = Stub(response(404, #"{"reason":"unknown"}"#))
    var outcome: LiveGrant.Outcome?
    LiveGrant.exchange(try XCTUnwrap(LiveGrant.request(path: path, credentials: credentials)), transport: stub) { outcome = $0 }
    XCTAssertEqual(stub.requests.count, 1)
    XCTAssertEqual(stub.requests.first?.value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
    XCTAssertEqual(outcome?.failure, .gone)
  }

  func testTokenNeverInLogLines() {
    let token = "TOPSECRETTOKEN"
    let outcomes = [
      LiveGrant.outcome(for: response(200, #"{"embedUrl":"https://hub.example.com/e","token":"\#(token)"}"#)),
      LiveGrant.outcome(for: response(410, #"{"reason":"expired"}"#)),
      LiveGrant.outcome(for: response(nil)),
      LiveGrant.outcome(for: response(500, #"{"reason":"\#(token)"}"#)),
    ]
    for out in outcomes {
      XCTAssertFalse(PushKitLog.format(out.logLine).contains(token))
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

  func testLivePresentMeansGrantNotRequested() {
    var gate = LiveGrantGate()
    XCTAssertFalse(gate.show(id: "a", hasLiveURL: true, hasGrant: true))
    XCTAssertFalse(gate.show(id: "b", hasLiveURL: false, hasGrant: false))
    XCTAssertTrue(gate.show(id: "c", hasLiveURL: false, hasGrant: true))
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
