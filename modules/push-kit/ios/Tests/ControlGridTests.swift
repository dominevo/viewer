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
    XCTAssertGreaterThanOrEqual(ControlGrid.cellWidth(width: 390, columns: 2), ControlGrid.minCellWidth)
  }

  func testHeightCountsWrappedRows() {
    XCTAssertEqual(ControlGrid.height(count: 0, width: 390), 0)
    XCTAssertEqual(ControlGrid.height(count: 2, width: 390), 52 + 8)
    XCTAssertEqual(ControlGrid.height(count: 3, width: 390), 2 * 52 + 6 + 8, "two columns wrap the third cell")
    XCTAssertEqual(ControlGrid.height(count: 4, width: 390), 2 * 52 + 6 + 8)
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
