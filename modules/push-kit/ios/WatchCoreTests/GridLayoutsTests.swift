import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The saved grids (planning#1431): the hub's answer is untrusted, so each rule a cell can break drops that cell, and the cells
/// that survive are placed on the widget's slots at the level the density and the span say.
final class GridLayoutsTests: XCTestCase {
  private func record(
    family: String = "large", density: String = "extended", cells: [[String: Any]], id: String = "grp_kitchen", name: String = "Kitchen"
  ) -> [String: Any] {
    ["id": id, "name": name, "family": family, "density": density, "cells": cells, "version": 3, "updatedAt": 1]
  }

  private func cell(_ slot: Int, _ span: Int, _ device: Int, label: String? = nil) -> [String: Any] {
    var out: [String: Any] = ["slot": slot, "span": span, "deviceId": device]
    if let label { out["label"] = label }
    return out
  }

  private func decode(_ record: [String: Any]) throws -> GridLayoutDecoded { try XCTUnwrap(GridLayoutWire.decode(record)) }

  func testAValidGridKeepsEveryCellAndItsLabel() throws {
    let decoded = try decode(record(cells: [cell(0, 2, 101, label: " Porch "), cell(2, 1, 102), cell(3, 1, 103)]))
    XCTAssertEqual(decoded.dropped, 0)
    XCTAssertEqual(
      decoded.layout.cells,
      [GridLayoutCell(slot: 0, span: 2, deviceId: 101, label: "Porch"), GridLayoutCell(slot: 2, span: 1, deviceId: 102), GridLayoutCell(slot: 3, span: 1, deviceId: 103)])
    XCTAssertEqual(decoded.layout.name, "Kitchen")
  }

  func testEveryRuleACellCanBreakDropsThatCellOnly() throws {
    let decoded = try decode(
      record(
        family: "medium", density: "compact",
        cells: [
          cell(8, 1, 1),  // slot outside the 4 x 2 grid
          cell(-1, 1, 2),  // negative slot
          cell(0, 3, 3),  // span that is not 1 or 2
          cell(1, 2, 4),  // a wide cell on an odd column
          cell(3, 2, 5),  // a wide cell running past the row
          cell(0, 1, 6),  // fine
          cell(0, 1, 7),  // slot taken
          cell(1, 1, 6),  // device twice
          cell(2, 2, 8),  // fine, fills 2 and 3
          cell(3, 1, 9),  // inside the wide cell
          ["slot": "x", "span": 1, "deviceId": 10],  // not numbers
          ["slot": 4, "span": 1, "deviceId": -2],  // negative device
        ]))
    XCTAssertEqual(decoded.layout.cells.map(\.deviceId), [6, 8])
    XCTAssertEqual(decoded.dropped, 10)
  }

  func testADeviceWhoseCellOverlappedMayStillBePlacedByALaterValidCell() throws {
    let decoded = try decode(record(cells: [cell(0, 1, 1), cell(0, 1, 2), cell(1, 1, 2)]))
    XCTAssertEqual(decoded.layout.cells.map(\.deviceId), [1, 2])
  }

  func testALabelThatIsEmptyOrTooLongIsTrimmedNeverTheReasonToDropTheCell() throws {
    let long = String(repeating: "x", count: 80)
    let decoded = try decode(record(cells: [cell(0, 1, 1, label: "   "), cell(1, 1, 2, label: long)]))
    XCTAssertNil(decoded.layout.cells[0].label)
    XCTAssertEqual(decoded.layout.cells[1].label?.count, GridLayoutWire.labelMax)
  }

  func testARecordTheBuildCannotUseIsNotAGrid() {
    XCTAssertNil(GridLayoutWire.decode(record(family: "huge", cells: [])))
    XCTAssertNil(GridLayoutWire.decode(record(density: "dense", cells: [])))
    XCTAssertNil(GridLayoutWire.decode(record(cells: [], id: "")))
    XCTAssertNil(GridLayoutWire.decode(["id": "grp_a", "name": "A", "family": "medium", "density": "compact"]))
    XCTAssertNil(GridLayoutWire.decode("grid"))
  }

  private func envelope(_ json: String, status: Int = 200) -> (Int, Data) { (status, Data(#"{"result":{"data":{"json":\#(json)}}}"#.utf8)) }

  func testOnlyANullPresetIsDeleted() throws {
    let (status, body) = envelope(#"{"preset":null}"#)
    guard case .deleted? = GridLayoutWire.decodeGet(status: status, data: body) else { return XCTFail("null is deleted") }
    // A reply with no `preset` at all, a refused status and a record that cannot be used are NOT a deletion.
    XCTAssertNil(GridLayoutWire.decodeGet(status: 200, data: envelope("{}").1))
    XCTAssertNil(GridLayoutWire.decodeGet(status: 500, data: body))
    XCTAssertNil(GridLayoutWire.decodeGet(status: 200, data: Data("nope".utf8)))
    XCTAssertNil(GridLayoutWire.decodeGet(status: 200, data: envelope(#"{"preset":{"id":"grp_a","family":"tiny"}}"#).1))
  }

  func testTheListDropsUnusableRecordsAndCountsThem() throws {
    let good = String(data: try JSONSerialization.data(withJSONObject: record(cells: [cell(0, 1, 1)])), encoding: .utf8) ?? ""
    let (status, body) = envelope(#"{"presets":[\#(good),{"id":"grp_b"}]}"#)
    let answer = try XCTUnwrap(GridLayoutWire.decodeList(status: status, data: body))
    XCTAssertEqual(answer.layouts.map(\.layout.id), ["grp_kitchen"])
    XCTAssertEqual(answer.unusable, 1)
    XCTAssertNil(GridLayoutWire.decodeList(status: 200, data: envelope("{}").1))
  }

  func testTheRequestsAskTheHubForTheCallersGridsByQuery() throws {
    let hub = URL(string: "https://hub.example.com")!
    let list = try XCTUnwrap(GridLayoutWire.listRequest(hub: hub, token: "tok"))
    XCTAssertTrue(list.url?.path.hasSuffix("/trpc/deviceTiles.listGridPresets") == true)
    XCTAssertEqual(list.httpMethod, "GET")
    let get = try XCTUnwrap(GridLayoutWire.getRequest(hub: hub, token: "tok", id: "grp_a"))
    XCTAssertTrue(get.url?.path.hasSuffix("/trpc/deviceTiles.getGridPreset") == true)
    XCTAssertTrue(get.url?.query?.contains("grp_a") == true)
    XCTAssertNil(GridLayoutWire.getRequest(hub: hub, token: "tok", id: ""))
  }

  // MARK: placement

  func testTheCellLevelFollowsTheDensityAndTheSpan() {
    let table: [(LevelWidgetDensity, GridLayoutFamily, Int, LevelCell)] = [
      (.extended, .medium, 1, .small), (.extended, .medium, 2, .mediumFull),
      (.extended, .large, 1, .row), (.extended, .large, 2, .mediumStrip),
      (.compact, .medium, 1, .tap), (.compact, .medium, 2, .row),
      (.compact, .large, 1, .tap), (.compact, .large, 2, .row),
    ]
    for (density, family, span, level) in table {
      XCTAssertEqual(GridLayoutPlanner.level(density: density, family: family, span: span), level, "\(density) \(family) \(span)")
    }
  }

  func testACellSitsAtItsRowMajorSlotAndAnEmptySlotKeepsItsPlace() throws {
    let layout = try decode(record(family: "medium", density: "compact", cells: [cell(0, 2, 1), cell(5, 1, 2), cell(7, 1, 3)])).layout
    let plan = try XCTUnwrap(GridLayoutPlanner.plan(layout, size: .medium, frame: CGSize(width: 338, height: 158)))
    XCTAssertEqual(plan.grid.columns, 4)
    XCTAssertEqual(plan.grid.rows, 2)
    XCTAssertEqual(plan.placements.map(\.origin), [LevelGridOrigin(column: 0, row: 0), LevelGridOrigin(column: 1, row: 1), LevelGridOrigin(column: 3, row: 1)])
    XCTAssertEqual(plan.placements.map(\.level), [.row, .tap, .tap])
  }

  func testAGridOfTheOtherWidgetSizeHasNoPlan() throws {
    let layout = try decode(record(family: "large", cells: [cell(0, 1, 1)])).layout
    XCTAssertNil(GridLayoutPlanner.plan(layout, size: .medium, frame: CGSize(width: 338, height: 158)))
    XCTAssertNotNil(GridLayoutPlanner.plan(layout, size: .large, frame: CGSize(width: 338, height: 354)))
    switch GridLayoutResolve.decide(.found(layout, live: true), size: .medium, frame: CGSize(width: 338, height: 158)) {
    case .message(let message): XCTAssertEqual(message, .otherSize(.large))
    case .show: XCTFail("a large grid is not drawn on a medium widget")
    }
  }

  func testTheSlotsMatchTheHubsTable() {
    XCTAssertEqual(LevelWidgetPlan.gridSlots(density: .extended, size: .medium).columns, 2)
    XCTAssertEqual(LevelWidgetPlan.gridSlots(density: .extended, size: .medium).rows, 1)
    XCTAssertEqual(LevelWidgetPlan.gridSlots(density: .extended, size: .large).rows, 4)
    XCTAssertEqual(LevelWidgetPlan.gridSlots(density: .compact, size: .medium).columns, 4)
    XCTAssertEqual(LevelWidgetPlan.gridSlots(density: .compact, size: .large).rows, 4)
  }

  /// The Devices widget's own formats (planning#1572) have their own places: a saved grid keeps the hub's table whatever they are.
  func testASavedGridIsPlacedOnTheHubsTableAndNotOnTheWidgetsFormats() throws {
    for family in GridLayoutFamily.allCases {
      for density in LevelWidgetDensity.allCases {
        let layout = try decode(record(family: family.rawValue, density: density.rawValue, cells: [cell(0, 1, 1)])).layout
        let plan = try XCTUnwrap(GridLayoutPlanner.plan(layout, size: family.size, frame: CGSize(width: 338, height: 300)))
        let slots = LevelWidgetPlan.gridSlots(density: density, size: family.size)
        XCTAssertEqual(plan.grid, LevelGrid(width: 338, height: 300, columns: slots.columns, rows: slots.rows))
      }
    }
    XCTAssertNil(GridLayoutWire.decode(record(family: "medium", density: "wide", cells: [cell(0, 1, 1)])), "a format of the widget is no density of the hub")
  }

  /// The title the hub keeps (planning#1617): trimmed and bounded, absent on an old record, and it takes its room from the rows.
  func testATitleIsDrawnOverTheRowsOfALargeGrid() throws {
    func layout(_ title: Any?, family: String = "large", density: String = "extended") throws -> SavedGrid {
      var entry = record(family: family, density: density, cells: [cell(0, 1, 1)])
      if let title { entry["title"] = title }
      return try decode(entry).layout
    }
    XCTAssertNil(try layout(nil).title)
    XCTAssertNil(try layout("  ").title)
    XCTAssertNil(try layout(7).title)
    XCTAssertEqual(try layout("  Ground floor ").title, "Ground floor")
    XCTAssertEqual(try layout(String(repeating: "x", count: 90)).title?.count, 64)

    let large = try XCTUnwrap(GridLayoutPlanner.plan(layout("Ground floor"), size: .large, frame: CGSize(width: 338, height: 354)))
    let bare = try XCTUnwrap(GridLayoutPlanner.plan(layout(nil), size: .large, frame: CGSize(width: 338, height: 354)))
    XCTAssertEqual(large.title, "Ground floor")
    XCTAssertNil(bare.title)
    XCTAssertEqual(bare.grid.header, 0)
    XCTAssertEqual(large.grid.unit, bare.grid.unit - LevelGrid.titleHeader / 4, accuracy: 0.001)
    // A Medium widget has no height to give: the title goes, not the devices.
    for density in ["compact", "extended"] {
      let medium = try layout("Ground floor", family: "medium", density: density)
      let plan = try XCTUnwrap(GridLayoutPlanner.plan(medium, size: .medium, frame: CGSize(width: 338, height: 158)))
      XCTAssertNil(plan.title)
      XCTAssertEqual(plan.grid.header, 0)
    }
  }

  func testAnEmptyGridAndAnotherServersPickSayWhy() throws {
    let empty = try decode(record(cells: [])).layout
    guard case .message(let message) = GridLayoutResolve.decide(.found(empty, live: true), size: .large, frame: CGSize(width: 338, height: 354)) else {
      return XCTFail("an empty grid draws nothing")
    }
    XCTAssertEqual(message, .empty)
    XCTAssertEqual(GridLayoutResolve.pick("hub-b:grp_a", signedInSlot: "hub-a"), .failure(.otherServer))
    XCTAssertEqual(GridLayoutResolve.pick("hub-a:grp_a", signedInSlot: "hub-a"), .success(GridLayoutPick(slot: "hub-a", gridId: "grp_a")))
    XCTAssertEqual(GridLayoutResolve.pick("grp_a", signedInSlot: "hub-a"), .failure(.gone))
    XCTAssertEqual(GridLayoutResolve.pick("hub-a:grp_a", signedInSlot: nil), .failure(.otherServer))
  }

  func testThePickCarriesItsServerAndSplitsAtTheLastColon() {
    let pick = GridLayoutPick(slot: "hub:a", gridId: "grp_x")
    XCTAssertEqual(pick.id, "hub:a:grp_x")
    XCTAssertEqual(GridLayoutPick(id: pick.id), pick)
    XCTAssertNil(GridLayoutPick(id: "grp_x"))
    XCTAssertNil(GridLayoutPick(id: "hub:"))
    XCTAssertNil(GridLayoutPick(id: GridLayoutPick.automaticId))
  }

  func testTheSubtitleNamesTheSizeAndTheDensityInTheUsersLanguage() throws {
    // The words say what is drawn, as the widget's own Density does (planning#1572); the hub's values are not renamed.
    let layout = try decode(record(family: "medium", density: "compact", cells: [])).layout
    XCTAssertEqual(layout.density.rawValue, "compact")
    XCTAssertEqual(LevelWidgetPlan.gridSlots(density: layout.density, size: .medium).columns, 4)
    XCTAssertEqual(GridLayoutText.subtitle(layout, preferredLanguages: ["en"]), "Medium · Squares")
    XCTAssertEqual(GridLayoutText.subtitle(layout, preferredLanguages: ["it-IT"]), "Medio · Quadrati")
    let two = try decode(record(family: "large", density: "extended", cells: [])).layout
    XCTAssertEqual(two.density.rawValue, "extended")
    XCTAssertEqual(LevelWidgetPlan.gridSlots(density: two.density, size: .large).columns, 2)
    XCTAssertEqual(GridLayoutText.subtitle(two, preferredLanguages: ["en"]), "Large · Compact")
    XCTAssertEqual(GridLayoutText.subtitle(two, preferredLanguages: ["it-IT"]), "Grande · Compatta")
    XCTAssertEqual(GridLayoutText.message(.otherSize(.large), preferredLanguages: ["en"]), "This layout is for a Large widget. Pick another layout in the widget settings")
  }
}
