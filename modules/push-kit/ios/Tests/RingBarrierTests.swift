import Foundation
import XCTest

@testable import PushKitCore

/// A hub nobody is signed in on must not ring; its push is still reported as a call and ended (planning#1756).
final class RingBarrierTests: XCTestCase {
  private let now = Date(timeIntervalSince1970: 1_000_000)
  private var suite = ""
  private var defaults: UserDefaults!

  override func setUp() {
    suite = "ring-barrier-\(UUID().uuidString)"
    defaults = UserDefaults(suiteName: suite)
  }

  override func tearDown() { defaults.removePersistentDomain(forName: suite) }

  func testEveryHubMayRingUntilToldOtherwise() {
    let barrier = RingBarrier(defaults: defaults)
    XCTAssertTrue(barrier.mayRing(.hub(key: "a")))
    XCTAssertTrue(barrier.mayRing(.legacy))
  }

  func testOneHubIsSilencedAndTheNextProcessReadsIt() {
    RingBarrier(defaults: defaults).setRinging(false, slot: .hub(key: "a"))
    let next = RingBarrier(defaults: defaults)
    XCTAssertFalse(next.mayRing(.hub(key: "a")))
    XCTAssertTrue(next.mayRing(.hub(key: "b")))
    XCTAssertTrue(next.mayRing(.legacy))
    next.setRinging(true, slot: .hub(key: "a"))
    XCTAssertTrue(next.mayRing(.hub(key: "a")))
  }

  /// What JavaScript says: false silences that hub and no other, true lifts it; no key is the old slot.
  func testWhatJavaScriptSaysReachesTheRightSlot() {
    let barrier = RingBarrier(defaults: defaults)
    barrier.setAllowed(false, hubKey: "a")
    XCTAssertFalse(barrier.mayRing(.hub(key: "a")))
    XCTAssertTrue(barrier.mayRing(.legacy))
    barrier.setAllowed(false, hubKey: nil)
    XCTAssertFalse(barrier.mayRing(.legacy))
    barrier.setAllowed(true, hubKey: "a")
    XCTAssertTrue(barrier.mayRing(.hub(key: "a")))
    XCTAssertFalse(barrier.mayRing(.legacy))
    barrier.setAllowed(true, hubKey: nil)
    XCTAssertTrue(barrier.mayRing(.legacy))
  }

  /// A push nothing could open names no hub: its own path reports and ends it.
  func testAnUnopenedPushIsNotJudgedHere() {
    XCTAssertTrue(RingBarrier(defaults: defaults).mayRing(nil))
  }

  private func parsed(_ op: String) -> RingPayload.Parsed {
    let body: [String: Any] = ["v": 1, "op": op, "cid": "evt-1", "dev": 7, "nam": "Front door"]
    return RingPayload.parse(userInfo: ["ring": body]) { _ in throw EnvelopeError.keyUnwrapFailed }
  }

  func testARingOfASilencedHubIsReportedAndEndedWithoutTheCameraName() {
    for op in ["ring", "cancel"] {
      let action = RingDecision.decide(parsed(op), liveCalls: [], mayRing: false, now: now)
      guard case .reportThenEnd(let uuid, let name, let reason, _) = action else {
        return XCTFail("a silenced hub must still be reported, and ended")
      }
      XCTAssertEqual(uuid, RingPayload.callUUID(for: "evt-1"))
      XCTAssertNil(name)
      XCTAssertEqual(reason, .failed)
    }
  }

  func testAWalkieOfASilencedHubIsReportedAndEndedWithoutTheSpeaker() {
    let voice = WalkieIncoming(sessionId: "s-1", speakerName: "Anna", listenURL: URL(string: "wss://h.test/l")!)
    XCTAssertEqual(
      WalkieCallDecision.decide(.voice(voice), doNotDisturb: false, busy: false, mayRing: false),
      .reportThenEnd(speaker: nil, why: "nobody signed in on this hub"))
  }
}
