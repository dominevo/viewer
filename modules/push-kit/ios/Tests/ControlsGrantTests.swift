import XCTest

@testable import PushKitCore

final class ControlsGrantTests: XCTestCase {
  private let ref = "dlv_AbCdEfGhIjKlMnOpQrStUv"
  private lazy var path = "controls/\(ref)"
  private let endpoint = URL(string: "https://hub.example.com")!
  private lazy var credentials = ApiCredentials(
    endpoint: endpoint, token: "DEVICE-TOKEN", expiresAt: Date(timeIntervalSince1970: 2_000_000_000))

  private func parse(_ attachments: [String]) throws -> PushPayload {
    try PushPayload.parse(userInfo: ["att": attachments, "tit": "Door"]) { _ in Data() }
  }

  private func response(_ status: Int?, _ json: String = "") -> LiveGrant.Response {
    LiveGrant.Response(status: status, body: Data(json.utf8))
  }

  // MARK: parse

  func testParsesTheReferenceNextToTheLiveOneAndTakesNoMediaSlot() throws {
    let payload = try parse(["IMAGE:artifact:art_still", "LIVE_GRANT:live/dlv_AbCdEfGhIjKlMnOpQrStUv", "CONTROLS_GRANT:\(path)"])
    XCTAssertEqual(payload.controlsGrantPath, path)
    XCTAssertEqual(payload.liveGrantPath, "live/dlv_AbCdEfGhIjKlMnOpQrStUv")
    XCTAssertNil(AttachmentPolicy.byteCap(mediaType: "CONTROLS_GRANT"))
    let parsed = MediaHandOver.parse(for: payload)
    XCTAssertEqual(parsed.items.count, 1)
    XCTAssertTrue(parsed.drops.isEmpty)
    XCTAssertTrue(AttachmentPlan.candidates(from: payload.attachments).allSatisfy { $0.mediaType == "IMAGE" })
  }

  func testOnlyAControlsCameraDeliveryPathIsAReference() throws {
    for bad in [
      "live/\(ref)", "controls", "controls/7", "controls/7/\(ref)", "controls/rule-1:trk-1:tgt-1", "controls/\(ref)/extra",
      "/controls/\(ref)", "controls/../\(ref)", "controls/\(ref)?x=1", "controls/dlv_short", "https://h/x",
    ] {
      XCTAssertNil(try parse(["CONTROLS_GRANT:\(bad)"]).controlsGrantPath, bad)
    }
  }

  func testAControlsReferenceAloneKeepsTheExtensionCategory() throws {
    XCTAssertTrue(ExtensionCategory.neededByPayload(try parse(["CONTROLS_GRANT:\(path)"]), hasButtons: false))
    XCTAssertFalse(ExtensionCategory.neededByPayload(try parse(["CONTROLS_GRANT:controls/7/\(ref)"]), hasButtons: false))
  }

  func testHandOverRoundTrip() throws {
    XCTAssertEqual(ControlsHandOver.userInfoValue(for: try parse(["CONTROLS_GRANT:\(path)"])), path)
    XCTAssertEqual(ControlsHandOver.path(fromUserInfo: [PushKitUserInfo.controlsGrantPath: path]), path)
    XCTAssertNil(ControlsHandOver.path(fromUserInfo: [PushKitUserInfo.controlsGrantPath: "live/dlv_AbCdEfGhIjKlMnOpQrStUv"]))
    XCTAssertNil(ControlsHandOver.path(fromUserInfo: [:]))
  }

  // MARK: which pass the controls use

  func testControlsReferenceWinsAndLiveIsTheFallback() {
    XCTAssertEqual(ControlsGrant.source(controlsPath: path, livePath: "live/dlv_AbCdEfGhIjKlMnOpQrStUv"), .controls(path: path))
    XCTAssertEqual(ControlsGrant.source(controlsPath: path, livePath: nil), .controls(path: path))
    XCTAssertEqual(ControlsGrant.source(controlsPath: nil, livePath: "live/dlv_AbCdEfGhIjKlMnOpQrStUv"), .live(path: "live/dlv_AbCdEfGhIjKlMnOpQrStUv"))
    XCTAssertNil(ControlsGrant.source(controlsPath: nil, livePath: nil))
  }

  // MARK: request

  func testRequestIsAPostOnTheSameDataPlaneWithTheDeviceBearer() throws {
    let request = try XCTUnwrap(ControlsGrant.request(path: path, credentials: credentials))
    XCTAssertEqual(request.httpMethod, "POST")
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example.com/addon/pipeline-analytics/controls/\(ref)")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
    XCTAssertNil(request.url?.query)
    XCTAssertNil(ControlsGrant.request(path: "live/dlv_AbCdEfGhIjKlMnOpQrStUv", credentials: credentials))
    XCTAssertNil(
      ControlsGrant.request(path: path, credentials: ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T")))
  }

  // MARK: answers

  func test200GivesAControlsPassOnTheExchangeEndpoint() throws {
    let now = Date(timeIntervalSince1970: 1_000)
    let out = ControlsGrant.outcome(
      for: response(200, #"{"shareToken":"TOK","expiresAt":1600000,"deviceId":7}"#), endpoint: endpoint, now: now)
    let pass = try XCTUnwrap(out.pass)
    XCTAssertEqual(pass.shareToken, "TOK")
    XCTAssertEqual(pass.deviceID, 7)
    XCTAssertEqual(pass.hubBase, endpoint)
    XCTAssertEqual(pass.expiresAt, Date(timeIntervalSince1970: 1_600))
    XCTAssertNil(out.liveURL)
    XCTAssertNil(out.failure)
    XCTAssertFalse(out.logLine.contains("TOK"))
  }

  func testMissingExpiryFallsBackToShorterThanTheTokenLife() throws {
    let now = Date(timeIntervalSince1970: 1_000)
    let out = ControlsGrant.outcome(for: response(200, #"{"shareToken":"TOK","deviceId":7}"#), endpoint: endpoint, now: now)
    XCTAssertEqual(out.pass?.expiresAt, now.addingTimeInterval(540))
  }

  func testBadBodiesGiveNoPass() {
    for body in ["{}", "nope", #"{"shareToken":"","deviceId":7}"#, #"{"shareToken":"T"}"#] {
      let out = ControlsGrant.outcome(for: response(200, body), endpoint: endpoint)
      XCTAssertNil(out.pass, body)
      XCTAssertEqual(out.failure, .unavailable, body)
    }
  }

  func testRefusalsMapToGoneOrUnavailable() {
    let cases: [(Int, String, LiveGrant.Failure)] = [
      (404, #"{"reason":"unknown"}"#, .gone), (404, #"{"reason":"expired"}"#, .gone),
      (409, #"{"reason":"camera-gone"}"#, .unavailable), (409, #"{"reason":"camera-disabled"}"#, .unavailable),
      (403, #"{"reason":"no-access"}"#, .unavailable), (503, "", .unavailable), (401, #"{"reason":"revoked"}"#, .unavailable),
    ]
    for (status, body, expected) in cases {
      let out = ControlsGrant.outcome(for: response(status, body), endpoint: endpoint)
      XCTAssertNil(out.pass)
      XCTAssertEqual(out.failure, expected, "\(status) \(body)")
      XCTAssertTrue(out.logLine.contains("status=\(status)"))
    }
    XCTAssertEqual(ControlsGrant.outcome(for: response(nil), endpoint: endpoint).failure, .unavailable)
  }

  // MARK: broker: expiry and renewal

  private final class Stub: LiveGrant.Transport {
    var answers: [LiveGrant.Response]
    var requests: [URLRequest] = []
    init(_ answers: [LiveGrant.Response]) { self.answers = answers }
    func post(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
      requests.append(request)
      completion(answers.isEmpty ? LiveGrant.Response(status: 503, body: Data()) : answers.removeFirst())
    }
  }

  private final class MemoryStore: SecretStore {
    var items: [String: Data] = [:]
    func read(service: String) throws -> Data? { items[service] }
    func write(_ data: Data, service: String) throws { items[service] = data }
    func remove(service: String) throws { items[service] = nil }
  }

  private func ok(_ token: String, expiresAtMs: Int) -> LiveGrant.Response {
    response(200, #"{"shareToken":"\#(token)","expiresAt":\#(expiresAtMs),"deviceId":7}"#)
  }

  func testBrokerReusesAValidPassThenExchangesAgainAfterExpiryAndKeepsLiveApart() {
    var clock = Date(timeIntervalSince1970: 1_000)
    let stub = Stub([ok("A", expiresAtMs: 1_600_000), ok("B", expiresAtMs: 2_600_000)])
    let broker = LivePassBroker(
      cache: LivePassCache(store: MemoryStore(), servicePrefix: "t"), transport: stub, now: { clock })
    var tokens: [String?] = []
    func ask() { broker.controlsPass(id: "n1", path: path, credentials: credentials) { tokens.append($0.pass?.shareToken) } }
    ask()
    ask()
    XCTAssertEqual(stub.requests.count, 1)
    clock = Date(timeIntervalSince1970: 1_700)
    ask()
    XCTAssertEqual(tokens, ["A", "A", "B"])
    XCTAssertEqual(stub.requests.count, 2)
    XCTAssertTrue(stub.requests.allSatisfy { $0.url?.path.contains("/controls/") == true })
  }

  func testRenewSkipsAStillValidCachedPass() {
    let clock = Date(timeIntervalSince1970: 1_000)
    let stub = Stub([ok("A", expiresAtMs: 1_600_000), ok("B", expiresAtMs: 1_600_000)])
    let broker = LivePassBroker(
      cache: LivePassCache(store: MemoryStore(), servicePrefix: "t"), transport: stub, now: { clock })
    var tokens: [String?] = []
    broker.controlsPass(id: "n1", path: path, credentials: credentials) { tokens.append($0.pass?.shareToken) }
    broker.controlsPass(id: "n1", path: path, credentials: credentials, renew: true) { tokens.append($0.pass?.shareToken) }
    XCTAssertEqual(tokens, ["A", "B"])
  }

  func testAGoneReferenceIsNotAskedAgainAndTheLivePassIsASeparateRecord() {
    let stub = Stub([response(404, #"{"reason":"expired"}"#)])
    let broker = LivePassBroker(cache: LivePassCache(store: MemoryStore(), servicePrefix: "t"), transport: stub)
    var failures: [LiveGrant.Failure?] = []
    broker.controlsPass(id: "n1", path: path, credentials: credentials) { failures.append($0.failure) }
    broker.controlsPass(id: "n1", path: path, credentials: credentials, renew: true) { failures.append($0.failure) }
    XCTAssertEqual(failures, [.gone, .gone])
    XCTAssertEqual(stub.requests.count, 1)
    // The live pass of the same notification is its own exchange, not poisoned by the controls one.
    broker.pass(id: "n1", path: "live/dlv_AbCdEfGhIjKlMnOpQrStUv", credentials: credentials) { _ in }
    XCTAssertEqual(stub.requests.count, 2)
    XCTAssertTrue(stub.requests[1].url?.path.contains("/live/") == true)
  }
}

final class ControlsPassRenewalTests: XCTestCase {
  func testFirstLossRenewsAndASecondBeforeAnAnswerIsFinal() {
    var renewal = ControlsPassRenewal()
    XCTAssertEqual(renewal.onPassLost(canRenew: true), .renew)
    XCTAssertEqual(renewal.onPassLost(canRenew: true), .unavailable)
  }

  func testAnAnsweredListReArmsTheRenewal() {
    var renewal = ControlsPassRenewal()
    XCTAssertEqual(renewal.onPassLost(canRenew: true), .renew)
    renewal.onListed()
    XCTAssertEqual(renewal.onPassLost(canRenew: true), .renew)
  }

  func testWithoutAControlsReferenceNothingRenews() {
    var renewal = ControlsPassRenewal()
    XCTAssertEqual(renewal.onPassLost(canRenew: false), .unavailable)
    XCTAssertFalse(renewal.hasRenewed)
  }

  func testResetForgetsTheRenewal() {
    var renewal = ControlsPassRenewal()
    _ = renewal.onPassLost(canRenew: true)
    renewal.reset()
    XCTAssertEqual(renewal.onPassLost(canRenew: true), .renew)
  }
}
