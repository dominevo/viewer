import XCTest

@testable import PushKitCore

final class ActionModelTests: XCTestCase {
  // MARK: METHOD::URL

  func testBackgroundCallTable() {
    struct Case { let value: String; let method: String?; let host: String?; let port: Int? }
    let cases: [Case] = [
      Case(value: "POST::https://hub.example.test/api/ack?sig=abc", method: "POST", host: "hub.example.test", port: nil),
      Case(value: "GET::https://hub.example.test/x", method: "GET", host: "hub.example.test", port: nil),
      Case(value: "POST::http://[::1]:8080/api/ack?sig=abc", method: "POST", host: "::1", port: 8080),
      Case(value: "POST::http://[2001:db8::1]/x?next=a::b", method: "POST", host: "2001:db8::1", port: nil),
      Case(value: "DELETE::http://192.0.2.10:3000/n/1", method: "DELETE", host: "192.0.2.10", port: 3000),
      Case(value: "POST:: https://hub.example.test/pad ", method: "POST", host: "hub.example.test", port: nil),
      // rejected
      Case(value: "https://hub.example.test/x", method: nil, host: nil, port: nil),
      Case(value: "http://[::1]/x", method: nil, host: nil, port: nil),  // no method: the first `::` is inside the literal
      Case(value: "post::https://hub.example.test/x", method: nil, host: nil, port: nil),
      Case(value: "FETCH::https://hub.example.test/x", method: nil, host: nil, port: nil),
      Case(value: "POST::", method: nil, host: nil, port: nil),
      Case(value: "POST::ftp://hub.example.test/x", method: nil, host: nil, port: nil),
      Case(value: "POST::javascript:alert(1)", method: nil, host: nil, port: nil),
      Case(value: "POST::http://", method: nil, host: nil, port: nil),
      Case(value: "POST::not a url", method: nil, host: nil, port: nil),
      Case(value: "", method: nil, host: nil, port: nil),
    ]
    for item in cases {
      let call = BackgroundCall(value: item.value)
      XCTAssertEqual(call?.method, item.method, item.value)
      XCTAssertEqual(call?.url.host, item.host, item.value)
      XCTAssertEqual(call?.url.port, item.port, item.value)
    }
  }

  func testQueryWithDoubleColonSurvivesWhole() throws {
    let call = try XCTUnwrap(BackgroundCall(value: "POST::https://hub.example.test/x?a=b::c&sig=1"))
    XCTAssertEqual(call.url.absoluteString, "https://hub.example.test/x?a=b::c&sig=1")
  }

  // MARK: parsing an action dictionary

  func testCompactCodesMapToTypes() {
    let expected: [Int: ActionType] = [
      1: .delete, 2: .markAsRead, 3: .openNotification, 4: .navigate,
      5: .backgroundCall, 6: .snooze, 7: .postpone, 8: .webhook,
    ]
    for (code, type) in expected {
      XCTAssertEqual(ActionModel(raw: ["t": code, "v": "x"], notificationId: "n")?.type, type)
    }
    XCTAssertNil(ActionModel(raw: ["t": 0], notificationId: "n"))
    XCTAssertNil(ActionModel(raw: ["t": 99], notificationId: "n"))
    XCTAssertNil(ActionModel(raw: ["type": "NOPE"], notificationId: "n"))
    XCTAssertNil(ActionModel(raw: [:], notificationId: "n"))
  }

  func testExpandedTypeIsCaseInsensitive() {
    XCTAssertEqual(ActionModel(raw: ["type": " navigate ", "value": "/x"], notificationId: nil)?.type, .navigate)
  }

  func testOmittedValuesAreFilledForFixedValueTypes() {
    XCTAssertEqual(ActionModel(raw: ["t": 3], notificationId: "n-1")?.value, "n-1")
    XCTAssertEqual(ActionModel(raw: ["t": 1], notificationId: "n-1")?.value, "delete_notification")
    XCTAssertEqual(ActionModel(raw: ["t": 2], notificationId: "n-1")?.value, "mark_as_read_notification")
    XCTAssertNil(ActionModel(raw: ["t": 5], notificationId: "n-1")?.value)
  }

  func testAuthenticationFlagIsOneFlagWithOneDefault() {
    XCTAssertFalse(ActionModel(raw: ["t": 4, "v": "x"], notificationId: nil)!.authenticationRequired)
    XCTAssertTrue(ActionModel(raw: ["t": 4, "v": "x", "authenticationRequired": true], notificationId: nil)!.authenticationRequired)
    // The older spelling means the same thing.
    XCTAssertTrue(ActionModel(raw: ["t": 4, "v": "x", "authRequired": true], notificationId: nil)!.authenticationRequired)
    // And the canonical one wins when both are present.
    XCTAssertFalse(
      ActionModel(raw: ["t": 4, "v": "x", "authenticationRequired": false, "authRequired": true], notificationId: nil)!
        .authenticationRequired)
  }

  // MARK: resolution, token gating

  func testNavigateOpenAndBackgroundCallNeedNoToken() {
    XCTAssertEqual(ActionModel(raw: ["t": 4, "v": "https://viewer.example.test/c/1"], notificationId: nil)!.resolve(hasToken: false),
      .navigate(destination: "https://viewer.example.test/c/1"))
    XCTAssertEqual(ActionModel(raw: ["t": 3], notificationId: "n-9")!.resolve(hasToken: false), .open(notificationId: "n-9"))
    let call = BackgroundCall(value: "POST::http://[::1]:8080/a?sig=1")!
    XCTAssertEqual(ActionModel(raw: ["t": 5, "v": "POST::http://[::1]:8080/a?sig=1"], notificationId: nil)!.resolve(hasToken: false),
      .backgroundCall(call))
  }

  func testApiActionsAreGatedOnAToken() {
    for code in [1, 2, 6, 7, 8] {
      let action = ActionModel(raw: ["t": code, "v": "5"], notificationId: "n")!
      XCTAssertEqual(action.resolve(hasToken: false), .unavailable(.tokenRequired), "code \(code)")
      if case .api(let type, _) = action.resolve(hasToken: true) {
        XCTAssertEqual(type, action.type)
      } else {
        XCTFail("code \(code) should resolve to an api action with a token")
      }
    }
  }

  func testMalformedBackgroundCallValueIsUnavailableNotExecuted() {
    XCTAssertEqual(ActionModel(raw: ["t": 5, "v": "mark_as_read_notification"], notificationId: nil)!.resolve(hasToken: true),
      .unavailable(.malformedValue))
    XCTAssertEqual(ActionModel(raw: ["t": 5], notificationId: nil)!.resolve(hasToken: true), .unavailable(.missingValue))
  }
}
