import XCTest

@testable import PushKitCore

final class ControlGridTests: XCTestCase {
  func testColumnsAreAlwaysTwo() {
    for width in [0.0, 100, 320, 359, 360, 390, 428, 1024] {
      XCTAssertEqual(ControlGrid.columns(width: width), 2, "width \(width)")
    }
  }

  func testCellsShareTheUsableWidth() {
    XCTAssertEqual(ControlGrid.cellWidth(width: 390, columns: 2), (390 - 28 - 10) / 2, accuracy: 0.001)
  }

  func testARowGrowsToItsTallestCellAndNeverBelowTheMinimum() {
    let heights = ControlGrid.rowHeights(cellHeights: [40, 120, 64, 70, 200], width: 390, minimum: 64)
    XCTAssertEqual(heights, [120, 70, 200])
    XCTAssertEqual(ControlGrid.rowHeights(cellHeights: [10, 20], width: 390, minimum: 64), [64])
    XCTAssertEqual(ControlGrid.height(rowHeights: [120, 70, 200]), 390 + 2 * 6 + 4 + 6)
    // With every cell within the minimum the measured grid is exactly the fixed one: nothing jumps.
    XCTAssertEqual(
      ControlGrid.height(rowHeights: ControlGrid.rowHeights(cellHeights: [30, 50, 64], width: 390, minimum: 64)),
      ControlGrid.height(count: 3, width: 390))
    XCTAssertEqual(ControlGrid.height(rowHeights: []), 0)
  }

  func testHeightCountsWrappedRows() {
    XCTAssertEqual(ControlGrid.height(count: 0, width: 390), 0)
    XCTAssertEqual(ControlGrid.height(count: 2, width: 390), 64 + 4 + 6)
    XCTAssertEqual(ControlGrid.height(count: 3, width: 390), 2 * 64 + 6 + 4 + 6, "two columns wrap the third cell")
    XCTAssertEqual(ControlGrid.height(count: 4, width: 390), 2 * 64 + 6 + 4 + 6)
  }

  func testActiveStates() {
    XCTAssertTrue(ControlGlyph.isActive(state: "unlocked"))
    XCTAssertFalse(ControlGlyph.isActive(state: "locked"))
    XCTAssertFalse(ControlGlyph.isActive(state: nil))
  }

  /// What the cell guards comes from the hub's `guarded` flag on the entry, never from the family word.
  func testAChipIsGuardedByTheHubFlagOrAConfirmNeverByItsFamily() {
    func chip(family: String, needsConfirm: Bool, guarded: Bool) -> ControlChip {
      ControlChip(
        key: "device:1", title: "Kitchen", state: nil, verb: nil, needsConfirm: needsConfirm, guarded: guarded, target: nil,
        family: family, deviceID: 1, iconKey: nil, rawState: nil)
    }
    XCTAssertTrue(chip(family: "light", needsConfirm: false, guarded: true).isGuarded, "the hub's flag decides, whatever the family")
    XCTAssertFalse(chip(family: "lock", needsConfirm: false, guarded: false).isGuarded, "a family word guards nothing by itself")
    XCTAssertTrue(chip(family: "cover", needsConfirm: true, guarded: false).isGuarded, "a confirm still guards")
    XCTAssertFalse(chip(family: "cover", needsConfirm: false, guarded: false).isGuarded, "a plain blind is not guarded")
  }

  func testOnlyInteractionNotAllowedMeansLocked() {
    XCTAssertTrue(DeviceLock.isLocked(keychainStatus: -25308))
    XCTAssertFalse(DeviceLock.isLocked(keychainStatus: 0))
    XCTAssertFalse(DeviceLock.isLocked(keychainStatus: -25299))
    XCTAssertFalse(DeviceLock.isLocked(keychainStatus: -25300))
  }

  func testRowHeightIsAParameterAndClamped() {
    XCTAssertEqual(ControlGrid.height(count: 4, width: 390, rowHeight: 70), 2 * 70 + 6 + 4 + 6)
    XCTAssertEqual(ControlGrid.clampedRowHeight(scaled: 40), 64)
    XCTAssertEqual(ControlGrid.clampedRowHeight(scaled: 70), 70)
    XCTAssertEqual(ControlGrid.clampedRowHeight(scaled: 200), 64 * 1.6, accuracy: 0.001)
  }

  func testLockedGuardedTapOpensTheAppAndNothingElseDoes() {
    XCTAssertEqual(ControlTap.decide(guarded: true, locked: true), .openApp)
    XCTAssertEqual(ControlTap.decide(guarded: true, locked: false), .proceed)
    XCTAssertEqual(ControlTap.decide(guarded: false, locked: true), .proceed)
    XCTAssertEqual(ControlTap.decide(guarded: false, locked: false), .proceed)
  }
}
