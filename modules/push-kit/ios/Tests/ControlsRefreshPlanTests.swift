import XCTest

@testable import PushKitCore

final class ControlsRefreshPlanTests: XCTestCase {
  private let t0 = Date(timeIntervalSince1970: 1_000_000)
  private func at(_ s: TimeInterval) -> Date { t0.addingTimeInterval(s) }

  func testNothingIsScheduledBeforeAnythingStarts() {
    XCTAssertNil(ControlsRefreshPlan().nextDelay(now: t0))
  }

  func testSettleReadsAtTheOffsetsWhileTheStateIsUnchanged() {
    var plan = ControlsRefreshPlan()
    plan.startSettle(key: "device:1", before: "locked", now: t0)
    XCTAssertEqual(plan.nextDelay(now: t0), 1)
    var clock: TimeInterval = 0
    for offset in ControlsRefreshPlan.settleOffsets {
      XCTAssertEqual(plan.nextDelay(now: at(clock)), offset - clock, "next read at \(offset)")
      clock = offset
      plan.listed(state: "locked", answered: true, now: at(clock))
    }
    XCTAssertNil(plan.nextDelay(now: at(clock)), "the schedule is bounded")
    XCTAssertNil(plan.settlingKey)
  }

  func testSettleEndsAsSoonAsTheTargetStateDiffers() {
    var plan = ControlsRefreshPlan()
    plan.startSettle(key: "device:1", before: "locked", now: t0)
    plan.listed(state: "locked", answered: true, now: at(0.1))
    XCTAssertEqual(plan.settlingKey, "device:1")
    plan.listed(state: "unlocked", answered: true, now: at(2))
    XCTAssertNil(plan.settlingKey)
    XCTAssertNil(plan.nextDelay(now: at(2)))
  }

  func testAFailedReadNeverCountsAsAChange() {
    var plan = ControlsRefreshPlan()
    plan.startSettle(key: "device:1", before: "locked", now: t0)
    plan.listed(state: nil, answered: false, now: at(1))
    XCTAssertEqual(plan.settlingKey, "device:1")
    XCTAssertEqual(plan.nextDelay(now: at(1)), 1)
  }

  func testALateReadSkipsTheOffsetsAlreadyPast() {
    var plan = ControlsRefreshPlan()
    plan.startSettle(key: "device:1", before: "locked", now: t0)
    plan.listed(state: "locked", answered: true, now: at(5))
    XCTAssertEqual(plan.nextDelay(now: at(5)), 3, "next offset is 8")
  }

  func testSlowRefreshRunsEveryTenSecondsAndStopsAtTheLimit() {
    var plan = ControlsRefreshPlan()
    plan.startVisible(now: t0)
    XCTAssertEqual(plan.nextDelay(now: t0), 10)
    XCTAssertEqual(plan.nextDelay(now: at(170)), 10)
    XCTAssertNil(plan.nextDelay(now: at(180)))
  }

  func testStopEndsBothSchedules() {
    var plan = ControlsRefreshPlan()
    plan.startVisible(now: t0)
    plan.startSettle(key: "device:1", before: nil, now: t0)
    plan.stop()
    XCTAssertNil(plan.nextDelay(now: t0))
    XCTAssertNil(plan.settlingKey)
  }

  func testTheSoonerOfSettleAndSlowWins() {
    var plan = ControlsRefreshPlan()
    plan.startVisible(now: t0)
    plan.startSettle(key: "device:1", before: "locked", now: t0)
    XCTAssertEqual(plan.nextDelay(now: t0), 1)
    plan.listed(state: "unlocked", answered: true, now: at(1))
    XCTAssertEqual(plan.nextDelay(now: at(1)), 10, "the slow refresh carries on after the settle")
  }

  func testAChipWithNoStateIsNeverSettledOrHeldBusy() {
    var plan = ControlsRefreshPlan()
    plan.startSettle(key: "action:1", before: nil, now: t0)
    XCTAssertNil(plan.settlingKey)
    XCTAssertNil(plan.nextDelay(now: t0))
  }

  func testAVanishedOrUnknownStateIsNoChangeYet() {
    var plan = ControlsRefreshPlan()
    plan.startSettle(key: "device:1", before: "locked", now: t0)
    plan.listed(state: nil, answered: true, now: at(1))
    XCTAssertEqual(plan.settlingKey, "device:1")
    XCTAssertEqual(plan.nextDelay(now: at(1)), 1)
  }
}
