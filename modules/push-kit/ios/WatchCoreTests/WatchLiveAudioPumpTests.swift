import XCTest

@testable import WatchCore

private final class FakeDriver: WatchAudioSessionDriver {
  var activations = 0
  var deactivations = 0
  var failNext = false

  func activate() throws {
    if failNext {
      failNext = false
      throw NSError(domain: "fake", code: 1)
    }
    activations += 1
  }

  func deactivate() { deactivations += 1 }
}

/// The live view's one audio session: holders share it, an interruption must not leave them on a dead one.
final class WatchAudioSessionCoreTests: XCTestCase {
  func testTheFirstHolderActivatesAndTheLastReleaseDeactivates() throws {
    let driver = FakeDriver()
    let core = WatchAudioSessionCore(driver: driver)
    try core.acquire("listen")
    try core.acquire("talk")
    XCTAssertEqual(driver.activations, 1)
    core.release("listen")
    XCTAssertEqual(driver.deactivations, 0)
    core.release("talk")
    XCTAssertEqual(driver.deactivations, 1)
    core.release("talk")
    XCTAssertEqual(driver.deactivations, 1, "a holder that is not there releases nothing")
  }

  func testAnAcquireAfterAnInterruptionActivatesAgain() throws {
    let driver = FakeDriver()
    let core = WatchAudioSessionCore(driver: driver)
    try core.acquire("listen")
    core.interruptionBegan()
    XCTAssertFalse(core.isActive)
    try core.acquire("talk")
    XCTAssertEqual(driver.activations, 2, "the talk press must not start the engine on a dead session")
    XCTAssertTrue(core.isActive)
  }

  func testTheEndOfAnInterruptionReactivatesForTheHoldersThatRemain() throws {
    let driver = FakeDriver()
    let core = WatchAudioSessionCore(driver: driver)
    try core.acquire("listen")
    core.interruptionBegan()
    XCTAssertTrue(core.interruptionEnded())
    XCTAssertEqual(driver.activations, 2)
    XCTAssertFalse(core.interruptionEnded(), "already active: nothing to do")
    XCTAssertEqual(driver.activations, 2)
  }

  func testAnInterruptionWithNoHolderLeavesTheSessionAlone() {
    let driver = FakeDriver()
    let core = WatchAudioSessionCore(driver: driver)
    core.interruptionBegan()
    XCTAssertFalse(core.interruptionEnded())
    XCTAssertEqual(driver.activations, 0)
  }

  func testAFailedActivationLeavesNoHolderBehind() {
    let driver = FakeDriver()
    driver.failNext = true
    let core = WatchAudioSessionCore(driver: driver)
    XCTAssertThrowsError(try core.acquire("talk"))
    XCTAssertEqual(core.holderCount, 0)
    XCTAssertNoThrow(try core.acquire("talk"))
    XCTAssertEqual(driver.activations, 1)
  }

  func testTwoModelsOfTheSameCameraHoldSeparately() throws {
    let driver = FakeDriver()
    let core = WatchAudioSessionCore(driver: driver)
    let old = WatchAudioSessionCore.token("listen", deviceId: 5)
    let new = WatchAudioSessionCore.token("listen", deviceId: 5)
    XCTAssertNotEqual(old, new, "a replaced screen builds a second model of the same camera")
    try core.acquire(old)
    try core.acquire(new)
    core.release(old)  // the old model's deinit
    XCTAssertEqual(driver.deactivations, 0, "the live view still holds the session")
    XCTAssertTrue(core.isActive)
    core.release(new)
    XCTAssertEqual(driver.deactivations, 1)
  }

  func testAPageThatSetsItsOwnCategoryIsRefusedUnderALiveView() throws {
    let driver = FakeDriver()
    let core = WatchAudioSessionCore(driver: driver)
    try core.acquire("listen")
    XCTAssertFalse(core.canAdopt("debug"))
    XCTAssertFalse(core.adopt("debug"))
    XCTAssertEqual(core.holderCount, 1)
    core.release("listen")
    XCTAssertTrue(core.canAdopt("debug"))
    XCTAssertTrue(core.adopt("debug"))
  }

  func testAnAdoptedHolderDeactivatesThroughTheCore() {
    let driver = FakeDriver()
    let core = WatchAudioSessionCore(driver: driver)
    core.adopt("debug")
    core.release("debug")
    XCTAssertEqual(driver.deactivations, 1)
    XCTAssertEqual(driver.activations, 0)
  }
}

private func ref(_ seq: Int, ms: Int = 1000) -> WatchAudioSegmentRef {
  WatchAudioSegmentRef(seq: seq, name: "seg-\(seq).aac", durationMs: ms)
}

/// Which segments the pump fetches and how much it keeps queued.
final class WatchAudioFeedTests: XCTestCase {
  func testItStartsAtTheNewestSegmentsThenOnlyTakesNewOnes() {
    var feed = WatchAudioFeed(startSegments: 2)
    XCTAssertEqual(feed.plan([ref(1), ref(2), ref(3), ref(4)]).fresh.map(\.seq), [3, 4])
    feed.consumed(3)
    feed.consumed(4)
    XCTAssertEqual(feed.plan([ref(3), ref(4)]).fresh, [])
    XCTAssertEqual(feed.plan([ref(4), ref(5), ref(6)]).fresh.map(\.seq), [5, 6])
  }

  func testASequenceThatGoesBackwardsRestartsAtTheEdge() {
    var feed = WatchAudioFeed(startSegments: 2)
    _ = feed.plan([ref(98), ref(99), ref(100)])
    feed.consumed(100)
    let plan = feed.plan([ref(0), ref(1), ref(2)])
    XCTAssertTrue(plan.reset)
    XCTAssertEqual(plan.fresh.map(\.seq), [1, 2])
  }

  func testAMediaSequenceThatJumpsAheadIsTakenWhole() {
    var feed = WatchAudioFeed(startSegments: 2)
    _ = feed.plan([ref(1), ref(2)])
    feed.consumed(2)
    let plan = feed.plan([ref(500), ref(501)])
    XCTAssertFalse(plan.reset)
    XCTAssertEqual(plan.fresh.map(\.seq), [500, 501])
  }

  func testTheQueueIsBoundedByFlushingTheOldestNotDroppingTheNewest() {
    var feed = WatchAudioFeed(maxQueuedMs: 3000)
    XCTAssertEqual(feed.admit(durationMs: 2000)?.0, .queue)
    XCTAssertEqual(feed.admit(durationMs: 1000)?.0, .queue)
    let (admission, generation) = feed.admit(durationMs: 2000)!
    XCTAssertEqual(admission, .flushThenQueue)
    XCTAssertEqual(feed.queuedMs, 2000, "only the new segment is queued after the flush")
    feed.played(durationMs: 2000, generation: generation - 1)
    XCTAssertEqual(feed.queuedMs, 2000, "a segment of the flushed generation finishing must not shrink the queue")
    feed.played(durationMs: 2000, generation: generation)
    XCTAssertEqual(feed.queuedMs, 0)
  }

  func testAFormatChangeFlushKeepsTheAccountingConsistent() {
    var feed = WatchAudioFeed()
    _ = feed.admit(durationMs: 1000)
    feed.flush()
    XCTAssertEqual(feed.queuedMs, 0)
  }

  func testNothingIsAdmittedAfterStop() {
    var feed = WatchAudioFeed()
    feed.stop()
    XCTAssertNil(feed.admit(durationMs: 1000), "a fetch that finishes after stop() must not restart the player")
    XCTAssertTrue(feed.stopped)
  }
}

final class WatchAudioFailureClockTests: XCTestCase {
  func testItGivesUpAfterTheLimitOfContinuousFailure() {
    var clock = WatchAudioFailureClock(limit: 15)
    let start = Date(timeIntervalSince1970: 1_000)
    XCTAssertFalse(clock.failed(at: start))
    XCTAssertFalse(clock.failed(at: start.addingTimeInterval(14)))
    XCTAssertTrue(clock.failed(at: start.addingTimeInterval(15)))
  }

  func testASuccessRestartsTheClock() {
    var clock = WatchAudioFailureClock(limit: 15)
    let start = Date(timeIntervalSince1970: 1_000)
    _ = clock.failed(at: start)
    clock.succeeded()
    XCTAssertFalse(clock.failed(at: start.addingTimeInterval(20)))
    XCTAssertFalse(clock.failed(at: start.addingTimeInterval(34)))
    XCTAssertTrue(clock.failed(at: start.addingTimeInterval(35)))
  }
}

final class WatchAudioPlaylistGapTests: XCTestCase {
  func testAGapInTheSegmentNamesKeepsTheNamedSequences() {
    let text = "#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:3\n#EXTINF:1.000,\nseg-3.aac\n#EXTINF:1.000,\nseg-5.aac\n"
    XCTAssertEqual(WatchAudioStream.parsePlaylist(text)?.map(\.seq), [3, 5])
  }

  func testAMediaSequenceTagThatDisagreesWithTheNamesDoesNotShiftThem() {
    let text = "#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:900\n#EXTINF:1.000,\nseg-10.aac\n#EXTINF:1.000,\nseg-11.aac\n"
    XCTAssertEqual(WatchAudioStream.parsePlaylist(text)?.map(\.seq), [10, 11])
  }

  func testASegmentWithoutAnExtinfIsSkipped() {
    let text = "#EXTM3U\nseg-1.aac\n#EXTINF:1.000,\nseg-2.aac\n"
    XCTAssertEqual(WatchAudioStream.parsePlaylist(text)?.map(\.seq), [2])
  }
}
