import Foundation
import XCTest

@testable import PushKitCore

/// One call-push registry, two kinds of push (planning#1305): the opened plaintext tells a walkie wake from a ring.
final class CallPushRouteTests: XCTestCase {
  private func sealed(_ body: [String: Any]) throws -> (push: [AnyHashable: Any], decrypt: (String) throws -> Data) {
    let plain = try JSONSerialization.data(withJSONObject: body)
    return (["e": "sealed", "n": "s-1"], { _ in plain })
  }

  private let wake: [String: Any] = [
    "v": 1, "kind": "walkie", "sessionId": "s-1", "codec": WalkieWire.codec,
    "listenUrl": "wss://hub.example.test/walkie/s-1/listen", "listenToken": "tok",
    "from": ["name": "Anna", "deviceId": 101],
  ]
  private let ring: [String: Any] = ["ring": ["v": 1, "op": "ring", "cid": "evt-1", "dev": 7]]

  func testAWalkieWakeIsRoutedToTheWalkieAndNotTheDoorbell() throws {
    let input = try sealed(wake)
    guard case .walkie(.voice(let voice)) = CallPushRoute.route(userInfo: input.push, decrypt: input.decrypt) else {
      return XCTFail("a wake must reach the walkie")
    }
    XCTAssertEqual(voice.speakerName, "Anna")
  }

  func testARingStaysARing() throws {
    let input = try sealed(ring)
    guard case .ring(.ring(let payload)) = CallPushRoute.route(userInfo: input.push, decrypt: input.decrypt) else {
      return XCTFail("a ring must stay a ring")
    }
    XCTAssertEqual(payload.callId, "evt-1")
  }

  func testAClearRingNeedsNoKey() {
    let route = CallPushRoute.route(userInfo: ring) { _ in throw EnvelopeError.keyUnwrapFailed }
    guard case .ring(.ring) = route else { return XCTFail("a clear ring parses") }
  }

  func testWhatCannotBeOpenedIsAReportedRingVerdictNeverDropped() {
    XCTAssertEqual(
      CallPushRoute.route(userInfo: ["e": "sealed"]) { _ in throw EnvelopeError.keyUnwrapFailed }, .ring(.invalid(.decryptionFailed)))
  }

  func testTheKeyIsOpenedOnce() throws {
    var opened = 0
    let plain = try JSONSerialization.data(withJSONObject: wake)
    _ = CallPushRoute.route(userInfo: ["e": "sealed", "n": "s-1"]) { _ in
      opened += 1
      return plain
    }
    XCTAssertEqual(opened, 1)
  }

  func testAnUnavailableRowNamesItsReasonAndAnUnknownReasonStaysGeneric() {
    let en = ["en"]
    XCTAssertEqual(WalkieText.unavailable(.dnd, preferredLanguages: en), "Do not disturb")
    XCTAssertEqual(WalkieText.unavailable(.noTransport, preferredLanguages: en), "This device can't be reached right now")
    XCTAssertEqual(WalkieText.unavailable(WalkieUnavailableReason(word: "something-new"), preferredLanguages: en), "Unavailable right now")
    XCTAssertEqual(WalkieText.unavailable(nil, preferredLanguages: en), "Unavailable right now")
  }

  func testAnUnansweredWalkieCallExpiresAndAnAnsweredOrEndedOneDoesNot() {
    let ringing = UUID()
    let answered = UUID()
    XCTAssertEqual(WalkieCallTimeout.seconds, 30)
    XCTAssertTrue(WalkieCallTimeout.shouldExpire(ringing, live: [ringing], answered: nil))
    XCTAssertTrue(WalkieCallTimeout.shouldExpire(ringing, live: [ringing, answered], answered: answered))
    XCTAssertFalse(WalkieCallTimeout.shouldExpire(answered, live: [answered], answered: answered))
    XCTAssertFalse(WalkieCallTimeout.shouldExpire(ringing, live: [], answered: nil))
  }

  func testAWalkieCallRingsUnlessDoNotDisturbOrBusy() {
    let voice = WalkieIncoming(sessionId: "s-1", speakerName: "Anna", listenURL: URL(string: "wss://h.test/l")!)
    XCTAssertEqual(WalkieCallDecision.decide(.voice(voice), doNotDisturb: false, busy: false, mayRing: true), .ring(voice))
    XCTAssertEqual(
      WalkieCallDecision.decide(.voice(voice), doNotDisturb: true, busy: false, mayRing: true), .reportThenEnd(speaker: "Anna", why: "do not disturb"))
    XCTAssertEqual(WalkieCallDecision.decide(.voice(voice), doNotDisturb: false, busy: true, mayRing: true), .reportThenEnd(speaker: "Anna", why: "busy"))
    XCTAssertEqual(
      WalkieCallDecision.decide(.invalid(.malformed), doNotDisturb: false, busy: false, mayRing: true), .reportThenEnd(speaker: nil, why: "malformed"))
  }
}
