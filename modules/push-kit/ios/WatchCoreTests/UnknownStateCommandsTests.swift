import XCTest

@testable import PushKitCore
@testable import WatchCore

/// A device whose state is unknown keeps its commands (planning#1465): unknown is never drawn as off, closed or locked, no
/// value is invented, and a control that needs a value to start from is left out rather than drawn inert.
final class UnknownStateCommandsTests: XCTestCase {
  private func tile(_ kind: String = "climate", state: String = "", tone: WatchTileTone = .muted, secondary: [WatchTileSecondary]) -> WatchTile {
    WatchTile(
      ref: .device(101), authority: 101, kind: kind, name: "Kitchen", stateText: "Unknown", value: nil, tone: tone, guarded: false,
      primary: nil, primaryGated: false, secondary: secondary, state: state)
  }

  // MARK: Detail controls

  func testAToggleWithNoStateOffersBothDirections() {
    XCTAssertTrue(WatchDetailControl.toggle(id: "t", label: "Kitchen light", on: nil).offersBothDirections)
    XCTAssertFalse(WatchDetailControl.toggle(id: "t", label: "Kitchen light", on: false).offersBothDirections)
    XCTAssertFalse(WatchDetailControl.toggle(id: "t", label: "Kitchen light", on: true).offersBothDirections)
    XCTAssertFalse(WatchDetailControl.action(id: "a", label: "Go", icon: "i", primary: false, confirm: nil).offersBothDirections)
  }

  func testBothDirectionsSubmitTheExplicitState() throws {
    let control = WatchDetailControl.toggle(id: "t", label: "Kitchen light", on: nil)
    XCTAssertEqual(try XCTUnwrap(WatchControlCommand.toggle(control, on: false)).value, .text("off"))
    XCTAssertEqual(try XCTUnwrap(WatchControlCommand.toggle(control, on: true)).value, .text("on"))
  }

  func testAnEditorOpensOnlyFromAReportedValue() {
    let none = WatchDetailControl.slider(id: "s", label: "Level", value: nil, min: 10, max: 90, step: 5, unit: "%")
    let some = WatchDetailControl.slider(id: "s", label: "Level", value: 30, min: 10, max: 90, step: 5, unit: "%")
    XCTAssertNil(none.editorStart, "a missing value does not start the editor at min")
    XCTAssertEqual(some.editorStart, 30)
    XCTAssertNil(WatchDetailControl.number(id: "n", label: "Gain", value: nil, step: nil, unit: "").editorStart, "nor at zero")
    XCTAssertEqual(WatchDetailControl.number(id: "n", label: "Gain", value: 0, step: nil, unit: "").editorStart, 0, "a reported zero is a value")
    XCTAssertNil(WatchDetailControl.toggle(id: "t", label: "x", on: true).editorStart)
  }

  // MARK: Row openers

  func testAnUnreportedLevelSpeedOrSetpointHasNoOpener() {
    let unread = tile(secondary: [
      .level(value: nil, step: 10), .speed(value: nil, steps: 4), .setpoint(value: nil, unit: "°C", min: 10, max: 30, step: 0.5),
    ])
    XCTAssertTrue(unread.extras().isEmpty)
    let read = tile(secondary: [.level(value: 40, step: 10), .speed(value: 0, steps: 4), .setpoint(value: 21, unit: "°C", min: 10, max: 30, step: 0.5)])
    XCTAssertEqual(read.extras().count, 3, "known values keep their openers, a reported zero included")
  }

  func testPositionAndModesStayWithoutAValue() {
    let blind = tile("cover", secondary: [.position(value: nil, canStop: true), .modes(current: nil, options: [WatchTileModeOption(value: "a", label: "A")])])
    let labels = blind.extras().map(\.action)
    XCTAssertTrue(labels.contains(WatchTileExtra.openDetailAction))
    XCTAssertTrue(labels.contains("stop"))
    XCTAssertTrue(labels.contains("setMode"))
  }

  // MARK: Widget row controls

  func testAnUnreportedStepperIsOmittedNotDrawnInert() {
    let unread = tile(secondary: [.setpoint(value: nil, unit: "°C", min: 10, max: 30, step: 0.5), .level(value: nil, step: 10), .speed(value: nil, steps: nil)])
    XCTAssertTrue(WidgetTileControls.controls(unread, languages: ["en"]).isEmpty)
    let mixed = tile(secondary: [.level(value: nil, step: 10), .speed(value: 50, steps: 4)])
    XCTAssertEqual(WidgetTileControls.controls(mixed, languages: ["en"]).count, 1, "only the stepper with a value stays")
  }

  // MARK: Palette

  func testALockWithNoKnownStateIsNeitherSecuredNorExposed() {
    XCTAssertEqual(ControlCategory.lock.role(state: nil), .info)
    XCTAssertEqual(ControlCategory.lock.role(state: "unknown"), .info)
    XCTAssertEqual(ControlCategory.lock.role(state: "locked"), .success, "a known state is unchanged")
    XCTAssertEqual(ControlCategory.lock.role(state: "unlocked"), .danger)
    XCTAssertEqual(ControlCategory.lock.role(state: "open"), .danger)
  }

  func testAWatchLockTileOfUnknownStateIsNeutral() {
    XCTAssertEqual(WatchTilePalette.role(of: tile("lock", state: "unknown", tone: .muted, secondary: [])), .info)
    XCTAssertEqual(WatchTilePalette.role(of: tile("lock", state: "", tone: .muted, secondary: [])), .success, "a hub that sent no state keeps the tone reading")
    XCTAssertEqual(WatchTilePalette.role(of: tile("lock", state: "locked", tone: .success, secondary: [])), .success)
    XCTAssertEqual(WatchTilePalette.role(of: tile("lock", state: "unlocked", tone: .danger, secondary: [])), .danger)
  }
}
