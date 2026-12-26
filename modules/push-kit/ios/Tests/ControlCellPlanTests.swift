import XCTest

@testable import PushKitCore

/// planning#1618: the device list is read again while a finger is on a cell.
final class ControlCellPlanTests: XCTestCase {
  private func slot(
    _ id: Int, control: String = "switch.on", line: String = "Turn on", state: String = "off", category: ControlCategory = .of("switch"),
    temperature: Bool = false, armed: Bool = false, enabled: Bool = true
  ) -> ControlCellSlot {
    ControlCellSlot(
      key: "device:\(id)", category: category, showsTemperature: temperature,
      action: .init(target: .device(id: id, control: control), line: line, state: state, guarded: false, armed: armed, enabled: enabled))
  }

  func testTheSameListKeepsEveryCellAndEveryTouch() {
    XCTAssertEqual(
      ControlCellPlan.steps(from: [slot(1), slot(2)], to: [slot(1), slot(2)]),
      [.keep(from: 0, dropsTouch: false), .keep(from: 1, dropsTouch: false)])
  }

  /// Each of these makes the tap mean something else than what the finger went down on.
  func testAChangedActionKeepsTheCellAndDropsTheTouch() {
    let changed = [
      slot(1, control: "switch.off"), slot(1, line: "Unlock to use"), slot(1, state: "on"), slot(1, armed: true), slot(1, enabled: false),
    ]
    for after in changed {
      XCTAssertEqual(
        ControlCellPlan.steps(from: [slot(1), slot(2)], to: [after, slot(2)]),
        [.keep(from: 0, dropsTouch: true), .keep(from: 1, dropsTouch: false)])
    }
  }

  func testAnotherOrderMovesTheCells() {
    XCTAssertEqual(
      ControlCellPlan.steps(from: [slot(1), slot(2), slot(3)], to: [slot(2), slot(1), slot(3)]),
      [.keep(from: 1, dropsTouch: true), .keep(from: 0, dropsTouch: true), .keep(from: 2, dropsTouch: false)])
  }

  func testOnlyWhatAppearedOrChangedKindIsMade() {
    XCTAssertEqual(
      ControlCellPlan.steps(from: [slot(1), slot(2), slot(3)], to: [slot(1), slot(2, category: .of("lock")), slot(3, temperature: true), slot(4)]),
      [.keep(from: 0, dropsTouch: false), .make, .make, .make])
    XCTAssertEqual(ControlCellPlan.steps(from: [slot(1), slot(2)], to: []), [])
  }

  /// A device listed twice still has two cells.
  func testACellIsKeptOnce() {
    XCTAssertEqual(ControlCellPlan.steps(from: [slot(1)], to: [slot(1), slot(1)]), [.keep(from: 0, dropsTouch: false), .make])
  }

  /// The drags and holds themselves are `scripts/tap-check`.
  func testTheGridCarriesThePlanOutAndTheControllerDropsTheTouch() throws {
    let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    let read = { (file: String) in try String(contentsOf: root.appendingPathComponent("ContentExtension/\(file)"), encoding: .utf8) }
    XCTAssertTrue(try read("ControlGridView.swift").contains("ControlCellPlan.steps("))
    XCTAssertTrue(try read("NotificationViewController.swift").contains("controlsRow.onTouchedCellChange = { [weak self] in self?.tapGuard.dropTouches() }"))
  }
}
