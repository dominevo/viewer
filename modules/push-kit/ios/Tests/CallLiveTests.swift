import XCTest

@testable import PushKitCore

final class CallLiveTests: XCTestCase {
  private let hub = ApiCredentials(endpoint: URL(string: "https://hub.test/")!, token: "device-token")

  func testThePassAnswerAndHangUpOfOneCall() throws {
    let cases: [(CallLiveRequest.Verb, String, String?)] = [
      (.get, "GET", nil), (.answered, "POST", #"{"answered":true}"#), (.hangUp, "DELETE", nil),
    ]
    for (verb, method, body) in cases {
      let request = try XCTUnwrap(CallLiveRequest.request(callId: "evt:1.a", verb: verb, credentials: hub))
      XCTAssertEqual(request.url?.absoluteString, "https://hub.test/addon/provider-personal-devices/call-live/evt%3A1.a")
      XCTAssertEqual(request.httpMethod, method)
      XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer device-token")
      XCTAssertEqual(request.httpBody.map { String(decoding: $0, as: UTF8.self) }, body)
    }
  }

  func testNeverInTheClearAndNeverAPathOfTheCallIdsOwn() {
    let clear = ApiCredentials(endpoint: URL(string: "http://hub.test")!, token: "device-token")
    XCTAssertNil(CallLiveRequest.request(callId: "cid", verb: .get, credentials: clear))
    for callId in ["..", ".", "a/b", "a?b", ""] {
      XCTAssertNil(CallLiveRequest.request(callId: callId, verb: .get, credentials: hub), callId)
    }
  }

  func testARefusedCredentialActsOnItsSlotAndTheAnswerIsStillHeard() {
    let device = ApiCredentials(endpoint: URL(string: "https://hub.test/")!, token: "device-token", expiresAt: Date(timeIntervalSinceNow: 3600))
    var sent: [URLRequest] = []
    var refused: [String] = []
    var answers: [Int?] = []
    let ask = { (credentials: ApiCredentials?, status: Int) in
      CallLiveRequest.ask(
        callId: "cid", verb: .get, credentials: credentials,
        send: { request, done in
          sent.append(request)
          done(status, Data(#"{"reason":"revoked"}"#.utf8))
        },
        refused: { action, token in refused.append("\(action) \(token)") }
      ) { status, _, _ in answers.append(status) }
    }
    ask(device, 200)
    XCTAssertEqual(refused, [])
    ask(device, 401)
    XCTAssertEqual(refused.count, 1)
    XCTAssertTrue(refused.first?.hasSuffix("device-token") == true)
    XCTAssertEqual(answers, [200, 401])
    ask(nil, 200)
    ask(hub, 200)
    XCTAssertEqual(sent.count, 2, "no credential of an extension, nothing sent")
    XCTAssertEqual(answers, [200, 401, nil, nil])
  }
}
