import Foundation
import XCTest

@testable import PushKitCore

/// The platform rule these pin: EVERY call push is reported as a call, so a push that cannot be used is
/// reported and ended, never dropped.
final class RingDecisionTests: XCTestCase {
  private let now = Date(timeIntervalSince1970: 1_000_000)
  private let fresh = UUID(uuidString: "00000000-0000-0000-0000-00000000F00D")!

  private func parsed(_ overrides: [String: Any] = [:]) -> RingPayload.Parsed {
    var body: [String: Any] = ["v": 1, "op": "ring", "cid": "evt-1", "dev": 7, "nam": "Front door", "hub": "hub-a"]
    body["exp"] = (now.timeIntervalSince1970 + 30) * 1000
    for (key, value) in overrides { body[key] = value }
    return RingPayload.parse(userInfo: ["ring": body]) { _ in throw EnvelopeError.keyUnwrapFailed }
  }

  private func decide(_ parsed: RingPayload.Parsed, live: Set<UUID> = []) -> RingAction {
    RingDecision.decide(parsed, liveCalls: live, mayRing: true, now: now, freshCallUUID: { self.fresh })
  }

  func testAFreshRingRings() {
    guard case .ring(let ring, let seconds) = decide(parsed()) else { return XCTFail("expected a ring") }
    XCTAssertEqual(ring.callId, "evt-1")
    XCTAssertEqual(seconds, 30, accuracy: 0.01)
  }

  func testAPushThatCannotBeReadIsReportedAndEndedNeverDropped() {
    let sealedWithAnUnknownKey = RingPayload.parse(userInfo: ["e": "sealed"]) { _ in throw EnvelopeError.keyUnwrapFailed }
    for invalid in [sealedWithAnUnknownKey, parsed(["v": 2]), parsed(["cid": "a/../b"]), parsed(["dev": 0])] {
      guard case .reportThenEnd(let uuid, _, let reason, _) = decide(invalid) else {
        return XCTFail("an unreadable call push must still be reported")
      }
      XCTAssertEqual(uuid, fresh)
      XCTAssertEqual(reason, .failed)
    }
  }

  func testARingThatArrivesAfterItsExpiryIsReportedAndEnded() {
    let late = parsed(["exp": (now.timeIntervalSince1970 - 1) * 1000])
    guard case .reportThenEnd(_, _, let reason, _) = decide(late) else { return XCTFail("a late ring must still be reported") }
    XCTAssertEqual(reason, .unanswered)
  }

  func testACancelIsReportedThenEndedWhetherOrNotTheRingIsLive() throws {
    let cancel = parsed(["op": "cancel", "rsn": "answered-elsewhere"])
    guard case .ring(let known) = cancel else { return XCTFail("a cancel parses") }
    for live in [Set<UUID>(), [known.callUUID]] {
      guard case .reportThenEnd(let uuid, _, let reason, _) = decide(cancel, live: live) else {
        return XCTFail("a cancel is a call push too")
      }
      XCTAssertEqual(uuid, known.callUUID)
      XCTAssertEqual(reason, .answeredElsewhere)
    }
  }

  func testATimeoutCancelEndsAsRemoteEnded() {
    guard case .reportThenEnd(_, _, let reason, _) = decide(parsed(["op": "cancel", "rsn": "timeout"])) else {
      return XCTFail("expected report then end")
    }
    XCTAssertEqual(reason, .remoteEnded)
  }

  func testTheSamePressSentAgainIsOneCallWithAFreshTimer() {
    guard case .ring(let first, _) = decide(parsed()), case .ring(let again, let seconds) = decide(parsed(["exp": (now.timeIntervalSince1970 + 12) * 1000]), live: [first.callUUID]) else {
      return XCTFail("a re-ring rings")
    }
    XCTAssertEqual(first.callUUID, again.callUUID)
    XCTAssertEqual(seconds, 12, accuracy: 0.01)
  }
}
