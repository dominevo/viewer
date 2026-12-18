import XCTest

@testable import WatchCore

/// The battery bounds of the watch live view (planning#1343): the 3 minute cap, the 30 s retry window and the
/// wrist-down pause, all on injected time.
final class WatchLiveBoundsTests: XCTestCase {
  private func playing(at nowMs: Double = 0) -> WatchLiveMachine {
    var machine = WatchLiveMachine(asleep: false)
    _ = machine.tap(nowMs: nowMs)
    _ = machine.handle(.frame(seq: 1), nowMs: nowMs)
    return machine
  }

  func testCapEndsTheLiveAtThreeMinutesAndKeepsItResumable() {
    var machine = playing()
    _ = machine.handle(.frame(seq: 2), nowMs: 179_000)
    XCTAssertEqual(machine.tick(nowMs: 179_999), .poll)
    XCTAssertEqual(machine.phase, .playing)
    XCTAssertEqual(machine.tick(nowMs: 180_000), .stop)
    XCTAssertEqual(machine.phase, .capped)
    XCTAssertEqual(WatchLiveText.notice(for: .capped, preferredLanguages: ["en"]), "Tap to resume")
    XCTAssertEqual(WatchLiveText.notice(for: .capped, preferredLanguages: ["it"]), "Tocca per riprendere")
  }

  func testAFrameArrivingPastTheCapStillEndsIt() {
    var machine = playing()
    XCTAssertEqual(machine.handle(.frame(seq: 2), nowMs: 181_000), .stop)
    XCTAssertEqual(machine.phase, .capped)
  }

  func testATapAfterTheCapResumesAndResetsTheClock() {
    var machine = playing()
    _ = machine.tick(nowMs: 180_000)
    XCTAssertTrue(machine.tap(nowMs: 200_000))
    XCTAssertEqual(machine.phase, .connecting(waking: false))
    _ = machine.handle(.frame(seq: 1), nowMs: 200_500)
    XCTAssertEqual(machine.tick(nowMs: 379_999), .poll)
    XCTAssertEqual(machine.tick(nowMs: 380_000), .stop)
    XCTAssertEqual(machine.phase, .capped)
  }

  func testLeavingAfterAPauseResetsAndAWristUpResumesNothing() {
    var machine = playing()
    XCTAssertEqual(machine.scene(active: false, nowMs: 10_000, keepSession: false), .pause(closeSession: true))
    machine.reset(asleep: false)
    XCTAssertEqual(machine.phase, .notStarted(asleep: false))
    XCTAssertEqual(machine.scene(active: true, nowMs: 20_000, keepSession: false), .none)
    XCTAssertTrue(machine.tap(nowMs: 20_000), "the tile can be started again")
  }

  func testLeavingAFailedLiveGoesBackToThePoster() {
    var machine = playing()
    _ = machine.unreachable(nowMs: 1_000)
    XCTAssertEqual(machine.unreachable(nowMs: 31_000), .stop)
    machine.reset(asleep: false)
    XCTAssertEqual(machine.phase, .notStarted(asleep: false))
    XCTAssertNil(machine.lastFrameAtMs)
  }

  func testListeningEndingWhilePausedAsksForTheSessionToClose() {
    var machine = playing()
    XCTAssertFalse(machine.sessionNoLongerKept(), "not paused")
    _ = machine.scene(active: false, nowMs: 5_000, keepSession: true)
    XCTAssertTrue(machine.sessionNoLongerKept())
    XCTAssertFalse(machine.sessionNoLongerKept(), "once")
    XCTAssertEqual(machine.scene(active: true, nowMs: 9_000, keepSession: false), .resume(openSession: true))
  }

  func testThirtySecondsOfUnreachableStopsFailed() {
    var machine = playing()
    XCTAssertEqual(machine.unreachable(nowMs: 10_000), .wait(seconds: 2))
    XCTAssertEqual(machine.phase, .stalled)
    XCTAssertEqual(machine.unreachable(nowMs: 39_999), .wait(seconds: 2))
    XCTAssertEqual(machine.unreachable(nowMs: 40_000), .stop)
    XCTAssertEqual(machine.phase, .failed(couldNotWake: false))
    XCTAssertEqual(
      WatchLiveText.notice(for: machine.phase, preferredLanguages: ["en"]), "Live unavailable · Tap to retry")
    XCTAssertTrue(machine.tap(nowMs: 41_000), "the failure is retried by a tap")
  }

  func testRetryAnswersCountLikeUnreachableAndTheTickerEnforcesTheWindow() {
    var machine = playing()
    XCTAssertEqual(machine.handle(.retry(afterS: 10), nowMs: 10_000), .wait(seconds: 10))
    XCTAssertEqual(machine.tick(nowMs: 39_999), .poll)
    XCTAssertEqual(machine.tick(nowMs: 40_000), .stop)
    XCTAssertEqual(machine.phase, .failed(couldNotWake: false))
  }

  func testAFrameWithinTheWindowResetsIt() {
    var machine = playing()
    _ = machine.unreachable(nowMs: 10_000)
    _ = machine.handle(.frame(seq: 2), nowMs: 35_000)
    XCTAssertEqual(machine.phase, .playing)
    XCTAssertEqual(machine.unreachable(nowMs: 36_000), .wait(seconds: 2))
    XCTAssertEqual(machine.unreachable(nowMs: 65_999), .wait(seconds: 2), "30 s count from the new first failure")
    XCTAssertEqual(machine.unreachable(nowMs: 66_000), .stop)
  }

  func testInactiveStopsPollingAndTheTickerAndActiveResumes() {
    var machine = playing()
    XCTAssertEqual(machine.scene(active: false, nowMs: 10_000, keepSession: false), .pause(closeSession: true))
    // Paused: the ticker and the cap clock do nothing, however late.
    XCTAssertEqual(machine.tick(nowMs: 900_000), .poll)
    XCTAssertEqual(machine.phase, .playing)
    XCTAssertEqual(machine.scene(active: true, nowMs: 900_000, keepSession: false), .resume(openSession: true))
    XCTAssertEqual(machine.phase, .connecting(waking: false))
    _ = machine.handle(.frame(seq: 1), nowMs: 900_500)
    XCTAssertEqual(machine.phase, .playing)
  }

  func testPausedTimeDoesNotCountTowardsTheCap() {
    var machine = playing()
    _ = machine.scene(active: false, nowMs: 100_000, keepSession: false)
    _ = machine.scene(active: true, nowMs: 500_000, keepSession: false)
    _ = machine.handle(.frame(seq: 2), nowMs: 500_100)
    XCTAssertEqual(machine.tick(nowMs: 579_999), .poll)
    XCTAssertEqual(machine.tick(nowMs: 580_000), .stop)
  }

  func testListeningKeepsTheSessionAcrossAPause() {
    var machine = playing()
    XCTAssertEqual(machine.scene(active: false, nowMs: 5_000, keepSession: true), .pause(closeSession: false))
    XCTAssertEqual(machine.scene(active: true, nowMs: 60_000, keepSession: true), .resume(openSession: false))
    XCTAssertEqual(machine.phase, .playing)
  }

  func testSceneChangesOnAnIdleOrRepeatedStateDoNothing() {
    var idle = WatchLiveMachine(asleep: false)
    XCTAssertEqual(idle.scene(active: false, nowMs: 1, keepSession: false), .none)
    XCTAssertEqual(idle.scene(active: true, nowMs: 2, keepSession: false), .none)
    var machine = playing()
    XCTAssertEqual(machine.scene(active: true, nowMs: 1_000, keepSession: false), .none)
    _ = machine.scene(active: false, nowMs: 2_000, keepSession: false)
    XCTAssertEqual(machine.scene(active: false, nowMs: 3_000, keepSession: false), .none)
  }
}
