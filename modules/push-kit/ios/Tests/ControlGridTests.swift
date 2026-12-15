import XCTest

@testable import PushKitCore

final class ControlGridTests: XCTestCase {
  func testColumnsFollowTheWidth() {
    XCTAssertEqual(ControlGrid.columns(width: 390), 3)
    XCTAssertEqual(ControlGrid.columns(width: 428), 3)
    XCTAssertEqual(ControlGrid.columns(width: 320), 2)
    XCTAssertEqual(ControlGrid.columns(width: 100), 1)
    XCTAssertEqual(ControlGrid.columns(width: 0), 1)
    // 3 columns need 3 * 104 + 2 * 10 + 28 = 360.
    XCTAssertEqual(ControlGrid.columns(width: 360), 3)
    XCTAssertEqual(ControlGrid.columns(width: 359), 2)
  }

  func testCellsShareTheUsableWidth() {
    XCTAssertEqual(ControlGrid.cellWidth(width: 390, columns: 3), (390 - 28 - 20) / 3, accuracy: 0.001)
    XCTAssertGreaterThanOrEqual(ControlGrid.cellWidth(width: 360, columns: 3), ControlGrid.minCellWidth)
  }

  func testHeightCountsWrappedRows() {
    XCTAssertEqual(ControlGrid.height(count: 0, width: 390), 0)
    XCTAssertEqual(ControlGrid.height(count: 3, width: 390), 52 + 8)
    XCTAssertEqual(ControlGrid.height(count: 4, width: 390), 2 * 52 + 6 + 8)
    XCTAssertEqual(ControlGrid.height(count: 3, width: 320), 2 * 52 + 6 + 8, "two columns wrap the third cell")
  }

  func testGlyphByFamilyAndState() {
    XCTAssertEqual(ControlGlyph.symbol(family: "lock", active: false), "lock")
    XCTAssertEqual(ControlGlyph.symbol(family: "lock", active: true), "lock.open")
    XCTAssertEqual(ControlGlyph.symbol(family: "light", active: true), "lightbulb.fill")
    XCTAssertEqual(ControlGlyph.symbol(family: "never-heard-of", active: false), "play")
    XCTAssertTrue(ControlGlyph.isActive(state: "unlocked"))
    XCTAssertFalse(ControlGlyph.isActive(state: "locked"))
    XCTAssertFalse(ControlGlyph.isActive(state: nil))
  }

  func testGuardedFamiliesAndTheHubFlag() {
    XCTAssertTrue(ControlGlyph.isGuarded(family: "lock", needsConfirm: false))
    XCTAssertTrue(ControlGlyph.isGuarded(family: "gate", needsConfirm: false))
    XCTAssertTrue(ControlGlyph.isGuarded(family: "garage", needsConfirm: false))
    XCTAssertTrue(ControlGlyph.isGuarded(family: "alarm", needsConfirm: false))
    XCTAssertFalse(ControlGlyph.isGuarded(family: "cover", needsConfirm: false), "a plain blind is not guarded")
    XCTAssertTrue(ControlGlyph.isGuarded(family: "cover", needsConfirm: true), "unless the hub asks for a confirm")
    XCTAssertTrue(ControlGlyph.isGuarded(family: "light", needsConfirm: true))
    XCTAssertFalse(ControlGlyph.isGuarded(family: "light", needsConfirm: false))
  }

  func testOnlyInteractionNotAllowedMeansLocked() {
    XCTAssertTrue(DeviceLock.isLocked(keychainStatus: -25308))
    XCTAssertFalse(DeviceLock.isLocked(keychainStatus: 0))
    XCTAssertFalse(DeviceLock.isLocked(keychainStatus: -25299))
    XCTAssertFalse(DeviceLock.isLocked(keychainStatus: -25300))
  }

  func testRowHeightIsAParameterAndClamped() {
    XCTAssertEqual(ControlGrid.height(count: 4, width: 390, rowHeight: 70), 2 * 70 + 6 + 8)
    XCTAssertEqual(ControlGrid.clampedRowHeight(scaled: 40), 52)
    XCTAssertEqual(ControlGrid.clampedRowHeight(scaled: 60), 60)
    XCTAssertEqual(ControlGrid.clampedRowHeight(scaled: 200), 52 * 1.6, accuracy: 0.001)
  }

  func testLockedGuardedTapOpensTheAppAndNothingElseDoes() {
    XCTAssertEqual(ControlTap.decide(guarded: true, locked: true), .openApp)
    XCTAssertEqual(ControlTap.decide(guarded: true, locked: false), .proceed)
    XCTAssertEqual(ControlTap.decide(guarded: false, locked: true), .proceed)
    XCTAssertEqual(ControlTap.decide(guarded: false, locked: false), .proceed)
  }
}
