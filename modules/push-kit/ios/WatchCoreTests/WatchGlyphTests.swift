import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchGlyphTests: XCTestCase {
  private func action(_ id: String = "turnOn") -> WatchTileAction {
    WatchTileAction(id: id, label: "Go", confirm: nil, needsInput: false, local: false)
  }

  private func tile(
    kind: String = "light", state: String = "on", tone: WatchTileTone = .warning, primary: Bool = true,
    guarded: Bool = false, animation: WatchTileAnimation = .none, icon: String = "lightbulb"
  ) -> WatchTile {
    WatchTile(
      ref: .device(1), authority: 1, kind: kind, name: "Dev", stateText: state, value: nil, tone: tone, guarded: guarded,
      primary: primary ? action() : nil, primaryGated: false, icon: icon, state: state, animation: animation)
  }

  func testOnIsSolidInTheTone() {
    let paint = WatchGlyph.paint(of: tile(), phase: .idle)
    XCTAssertEqual(paint.fill, .solid)
    XCTAssertEqual(paint.tone, .warning)
    XCTAssertTrue(paint.tappable)
    XCTAssertFalse(paint.spinner)
  }

  func testOffIsAnOutlineInTheMutedInk() {
    let paint = WatchGlyph.paint(of: tile(state: "off", tone: .muted), phase: .idle)
    XCTAssertEqual(paint.fill, .outline)
    XCTAssertEqual(paint.tone, .muted)
    XCTAssertTrue(paint.tappable)
    let colors = WatchGlyph.colors(of: paint, in: Palette.dark)
    XCTAssertNil(colors.background)
    XCTAssertEqual(colors.ring, Palette.dark.foregroundSubtle)
  }

  func testAnOffLightPaintsTheCatalogOffVariantAndAnOnLightTheBaseIcon() {
    XCTAssertEqual(WatchGlyph.paint(of: tile(state: "on"), phase: .idle).icon, "lightbulb")
    XCTAssertEqual(WatchGlyph.paint(of: tile(state: "off", tone: .muted), phase: .idle).icon, "lightbulb-off")
  }

  func testAnOffTileWhoseKeyHasNoOffSiblingKeepsItsIcon() {
    XCTAssertNil(CatalogIcons.offVariants["bell-ring"])
    XCTAssertEqual(
      WatchGlyph.paint(of: tile(state: "off", tone: .muted, icon: "bell-ring"), phase: .idle).icon, "bell-ring")
  }

  func testUnknownIsDashedAndInert() {
    let paint = WatchGlyph.paint(of: tile(state: "unknown", tone: .warning), phase: .idle)
    XCTAssertEqual(paint.fill, .dashed)
    XCTAssertEqual(paint.tone, .muted)
    XCTAssertFalse(paint.tappable)
  }

  func testOfflineIsAnOutlineWithTheWifiOffIconAndInert() {
    let paint = WatchGlyph.paint(of: tile(state: "offline", tone: .muted), phase: .idle)
    XCTAssertEqual(paint.fill, .outline)
    XCTAssertEqual(paint.icon, WatchGlyph.offlineIcon)
    XCTAssertFalse(paint.tappable)
  }

  func testASensorWithoutAPrimaryIsAnOutlineInItsToneAndInert() {
    let paint = WatchGlyph.paint(of: tile(kind: "sensor-measurement", state: "high", tone: .danger, primary: false), phase: .idle)
    XCTAssertEqual(paint.fill, .outline)
    XCTAssertEqual(paint.tone, .danger)
    XCTAssertFalse(paint.tappable)
    let colors = WatchGlyph.colors(of: paint, in: Palette.dark)
    XCTAssertEqual(colors.ring, Palette.dark.danger)
  }

  func testARunInFlightSpinsAndTakesNoSecondTap() {
    let paint = WatchGlyph.paint(of: tile(), phase: .running)
    XCTAssertTrue(paint.spinner)
    XCTAssertFalse(paint.tappable)
  }

  func testAPendingRunKeepsTheSpinnerAfterTheRowIsDone() {
    XCTAssertTrue(WatchGlyph.paint(of: tile(), phase: .done, awaiting: true).spinner)
    XCTAssertFalse(WatchGlyph.paint(of: tile(), phase: .done, awaiting: false).spinner)
  }

  func testAMovingCoverAnimatesAndStaysTappableForStop() {
    let paint = WatchGlyph.paint(of: tile(kind: "cover", state: "moving", tone: .info, animation: .spin), phase: .idle)
    XCTAssertEqual(paint.motion, .spin)
    XCTAssertTrue(paint.tappable)
  }

  func testAGuardedDeviceCarriesTheLockBadge() {
    XCTAssertEqual(WatchGlyph.paint(of: tile(kind: "lock", state: "locked", tone: .success, guarded: true), phase: .idle).badge, .lock)
    XCTAssertNil(WatchGlyph.paint(of: tile(), phase: .idle).badge)
  }

  func testTheWireCarriesStateAndAnimation() throws {
    let data = Data(
      #"""
      {"result":{"data":{"json":{"unchanged":false,"revision":"r","tiles":[{"v":1,"ref":{"kind":"device","deviceId":4},"authority":4,"kind":"cover","state":"moving","animation":"pulse","name":"Shutter","tone":"info","stateText":{"key":"s","params":{},"text":"Opening"},"value":null,"guarded":false,"primary":null,"primaryGated":false}]}}}}
      """#.utf8)
    guard case .tiles(let list, _) = WatchTilesWire.decodeBatch(status: 200, data: data, expected: 1), let tile = list[0]
    else { return XCTFail("did not decode") }
    XCTAssertEqual(tile.state, "moving")
    XCTAssertEqual(tile.animation, .pulse)
  }

  // MARK: pending re-read

  func testTheRereadScheduleIsBoundedAndGrows() {
    XCTAssertEqual(WatchPendingReread.delay(afterAttempts: 0), 2)
    XCTAssertEqual(WatchPendingReread.delay(afterAttempts: 1), 4)
    XCTAssertEqual(WatchPendingReread.delay(afterAttempts: 2), 8)
    XCTAssertNil(WatchPendingReread.delay(afterAttempts: 3))
  }

  func testTheRereadWaitsWhileTheStateIsUnchangedAndStopsWhenItMoves() {
    let moving = tile(kind: "cover", state: "moving", tone: .info)
    XCTAssertFalse(WatchPendingReread.settled(baseline: moving, current: moving))
    XCTAssertTrue(WatchPendingReread.settled(baseline: moving, current: tile(kind: "cover", state: "closed", tone: .muted)))
    XCTAssertTrue(WatchPendingReread.settled(baseline: moving, current: nil))
  }
}
