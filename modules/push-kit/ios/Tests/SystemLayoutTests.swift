import XCTest

@testable import PushKitCore

/// Which layout a size takes for a number of rows, and which rows each page holds: every row is on exactly one page.
final class SystemLayoutTests: XCTestCase {
  func testSmallHoldsSevenThenTurnsPages() {
    for rows in 1...7 {
      let plan = SystemPlan.devices(rows, .small)
      XCTAssertEqual(plan.pages(rows), 1, "\(rows)")
      XCTAssertEqual(plan.columns, 1)
      XCTAssertEqual(plan.beside, rows <= 4, "\(rows)")
      XCTAssertFalse(plan.roomy)
    }
    XCTAssertEqual(SystemPlan.devices(8, .small).pages(8), 2)
    XCTAssertEqual(SystemPlan.devices(13, .small).pages(13), 3)
    XCTAssertEqual(SystemPlan.devices(20, .small, told: true).pages(20), 4)
    XCTAssertEqual(SystemPlan.devices(7, .small, told: true).pages(7), 1)
  }

  func testMediumHasTheRoomUpToSevenAndTwoColumnsUpToFourteen() {
    XCTAssertEqual(SystemPlan.devices(7, .medium), SystemPlan(columns: 1, slots: 7, perPage: 7, roomy: true))
    XCTAssertEqual(SystemPlan.devices(8, .medium), SystemPlan(columns: 2, slots: 7, perPage: 14, roomy: false))
    XCTAssertEqual(SystemPlan.devices(14, .medium).pages(14), 1)
    XCTAssertEqual(SystemPlan.devices(15, .medium).pages(15), 2)
  }

  func testLargeHoldsFifteenWithTheRoom() {
    XCTAssertEqual(SystemPlan.devices(15, .large), SystemPlan(columns: 1, slots: 15, perPage: 15, roomy: true))
    XCTAssertEqual(SystemPlan.devices(16, .large).pages(16), 2)
    XCTAssertTrue(SystemPlan.devices(16, .large).roomy)
  }

  func testCameras() {
    XCTAssertEqual(SystemPlan.cameras(10, .medium), SystemPlan(columns: 2, slots: 5, perPage: 10, roomy: false))
    XCTAssertEqual(SystemPlan.cameras(24, .medium).pages(24), 3)
    XCTAssertEqual(SystemPlan.cameras(24, .medium).perPage, 8)
    XCTAssertEqual(SystemPlan.cameras(10, .large).columns, 1)
    XCTAssertEqual(SystemPlan.cameras(24, .large), SystemPlan(columns: 2, slots: 12, perPage: 24, roomy: false))
    XCTAssertEqual(SystemPlan.cameras(25, .large).pages(25), 2)
  }

  func testNodes() {
    XCTAssertEqual(SystemPlan.nodes(6, .medium).pages(6), 1)
    XCTAssertEqual(SystemPlan.nodes(7, .medium).pages(7), 2)
    XCTAssertEqual(SystemPlan.nodes(8, .large).pages(8), 1)
    XCTAssertEqual(SystemPlan.nodes(9, .large).pages(9), 2)
  }

  func testFewerRowsGetMoreAirButNeverLessThanAPageWould() {
    for size in [WidgetSizeClass.small, .medium, .large] {
      for rows in 1...40 {
        let plan = SystemPlan.devices(rows, size)
        XCTAssertGreaterThanOrEqual(plan.slots * plan.columns, min(rows, plan.perPage), "\(size) \(rows)")
      }
    }
  }

  func testTheArrowWrapsAroundAndAnyNumberFallsOnAPage() {
    XCTAssertEqual((0...4).map { SystemPaging.page($0, of: 3) }, [0, 1, 2, 0, 1])
    XCTAssertEqual(SystemPaging.page(7, of: 1), 0)
    XCTAssertEqual(SystemPaging.page(-1, of: 3), 2)
    // The list got shorter since the tap.
    XCTAssertEqual(SystemPaging.page(5, of: 2), 1)
  }

  func testTheThreeFamiliesTogetherLoseNoRowAndRepeatTheirTitle() {
    XCTAssertEqual(SystemSections.pages([7, 4, 3]).count, 1)
    XCTAssertEqual(SystemSections.pages([0, 0, 0]), [[0, 1, 2].map { SystemSections.Slice(family: $0, rows: 0..<0) }])
    for counts in [[7, 4, 3], [24, 0, 0], [25, 1, 40], [100, 100, 100], [1, 60, 2], [13, 13, 3]] {
      let pages = SystemSections.pages(counts)
      for (family, count) in counts.enumerated() {
        let rows = pages.flatMap { $0 }.filter { $0.family == family }.flatMap { Array($0.rows) }
        XCTAssertEqual(rows, Array(0..<count), "\(counts)")
      }
      for page in pages {
        XCTAssertFalse(page.isEmpty, "\(counts)")
        XCTAssertLessThanOrEqual(page.map(SystemSections.cost).reduce(0, +), pages.count == 1 ? 18 : 16, "\(counts)")
      }
    }
  }
}
