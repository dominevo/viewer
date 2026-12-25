import XCTest

@testable import PushKitCore

final class RuleActionTests: XCTestCase {
  private let creds = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "DEVICE-TOKEN")
  private var intents: PendingIntentStore!

  override func setUp() {
    intents = PendingIntentStore(defaults: UserDefaults(suiteName: "rule-\(UUID().uuidString)")!, servicePrefix: "pk-test")
  }

  func testParseOfARuleEntry() throws {
    let model = try XCTUnwrap(
      ActionModel(
        raw: ["t": "RULE", "c": "close-gate", "title": "Close", "icon": "lock", "destructive": true,
          "authenticationRequired": true], notificationId: "d1"))
    XCTAssertEqual(model.type, .rule)
    XCTAssertEqual(model.ruleCode, "close-gate")
    XCTAssertEqual(model.title, "Close")
    XCTAssertEqual(model.icon, "lock")
    XCTAssertTrue(model.destructive)
    XCTAssertTrue(model.authenticationRequired)
    XCTAssertEqual(model.resolve(hasToken: false), .ruleAction(code: "close-gate"))
    let plain = try XCTUnwrap(ActionModel(raw: ["t": "RULE", "c": "x", "title": "T"], notificationId: nil))
    XCTAssertFalse(plain.destructive)
    XCTAssertFalse(plain.authenticationRequired)
  }

  func testARuleEntryWithoutACodeOrTitleIsDropped() {
    XCTAssertNil(ActionModel(raw: ["t": "RULE", "title": "T"], notificationId: nil))
    XCTAssertNil(ActionModel(raw: ["t": "RULE", "c": "", "title": "T"], notificationId: nil))
    XCTAssertNil(ActionModel(raw: ["t": "RULE", "c": "x"], notificationId: nil))
  }

  private func executor(_ http: BodyHTTP, credentials: ApiCredentials?) -> ActionExecutor {
    ActionExecutor(
      intents: intents, http: http, credentials: nil, hubCredentialsForSlot: { _ in credentials }, removeDelivered: { _ in })
  }

  private func run(_ http: BodyHTTP, credentials: ApiCredentials? = nil) async -> ActionOutcome {
    let action = ActionModel(type: .rule, value: nil, title: "Close", ruleCode: "close-gate")
    return await executor(http, credentials: credentials ?? creds).execute(action, notificationId: "dlv_AbCdEfGhIjKlMnOpQrStUv", tapURL: nil)
  }

  func testRuleButtonPostsWithTheBearerHeaderOnly() async throws {
    let http = BodyHTTP()
    http.body = Data(#"{"ok":true}"#.utf8)
    let outcome = await run(http)
    XCTAssertEqual(outcome, .completed)
    let request = try XCTUnwrap(http.requests.first)
    XCTAssertEqual(request.httpMethod, "POST")
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example.com/addon/pipeline-analytics/action/dlv_AbCdEfGhIjKlMnOpQrStUv/close-gate")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
    XCTAssertFalse(request.url?.absoluteString.contains("DEVICE-TOKEN") ?? true)
    XCTAssertNil(request.httpBody)
  }

  func testAnOldDeliveryNameNeverReachesTheHub() async {
    // A camera id, the internal outbox id and a UUID were the old names; the hub refuses them, so none is sent.
    for old in ["7", "rule-1:trk-1:tgt-1", "11111111-2222-3333-4444-555555555555"] {
      let http = BodyHTTP()
      let action = ActionModel(type: .rule, value: nil, title: "Close", ruleCode: "close-gate")
      let outcome = await executor(http, credentials: creds).execute(action, notificationId: old, tapURL: nil)
      XCTAssertEqual(outcome, .failed("no-credentials"), old)
      XCTAssertTrue(http.requests.isEmpty, old)
    }
  }

  func testEveryRefusalIsAVisibleFailureAndNothingIsRetried() async {
    let cases: [(Int, String, String)] = [
      (409, #"{"reason":"already-used"}"#, "http-409-already-used"),
      (409, #"{"reason":"refused","detail":"door open"}"#, "http-409-refused"),
      (410, "", "gone"), (404, #"{"reason":"unknown"}"#, "gone"),
      (403, #"{"reason":"unknown-action"}"#, "http-403-unknown-action"),
      (401, #"{"reason":"revoked"}"#, "credential-revoked"), (500, #"{"reason":"failed"}"#, "http-500-failed"),
    ]
    for (status, body, reason) in cases {
      let http = BodyHTTP()
      http.status = status
      http.body = Data(body.utf8)
      let outcome = await run(http)
      XCTAssertEqual(outcome, .failed(reason), "\(status)")
      XCTAssertEqual(http.requests.count, 1)
    }
  }

  func testNoCredentialsAndNetworkErrorsFail() async {
    let none = BodyHTTP()
    let a = await executor(none, credentials: nil).execute(
      ActionModel(type: .rule, value: nil, title: "T", ruleCode: "c"), notificationId: "d1", tapURL: nil)
    XCTAssertEqual(a, .failed("no-credentials"))
    XCTAssertTrue(none.requests.isEmpty)
    let down = BodyHTTP()
    // Only an error that proves no connection was made says "not sent"; after the others the hub may have run it.
    for code: URLError.Code in [.notConnectedToInternet, .cannotFindHost, .cannotConnectToHost] {
      down.failure = URLError(code)
      let b = await run(down)
      XCTAssertEqual(b, .failed("not-sent"), "\(code)")
    }
    for code: URLError.Code in [.timedOut, .networkConnectionLost, .secureConnectionFailed, .cancelled] {
      down.failure = URLError(code)
      let b = await run(down)
      XCTAssertEqual(b, .failed("network"), "\(code)")
    }
  }
}
