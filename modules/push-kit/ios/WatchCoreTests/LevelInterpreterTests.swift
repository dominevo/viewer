import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The level interpreter (planning#1417), run on the hub projector's own output (`Tests/Fixtures/levels`): the primary is one
/// button, a cover shows every action it has, a label-less fit goes icon only before an action drops, and nothing is invented.
final class LevelInterpreterTests: XCTestCase {
  static func device(_ name: String, values: [String: WidgetValue] = [:], label: String? = nil, slot: String? = nil, gated: Bool = false, primary: [String: Any] = [:], editTile: (inout [String: Any]) -> Void = { _ in }, file: StaticString = #filePath)
    throws -> LevelDevice
  {
    let url = URL(fileURLWithPath: "\(file)").deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("Tests/Fixtures/levels/\(name).json")
    var root = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
    if gated, var tile = root["tile"] as? [String: Any] {
      tile["primaryGated"] = true
      root["tile"] = tile
    }
    if !primary.isEmpty, var tile = root["tile"] as? [String: Any], var own = tile["primary"] as? [String: Any] {
      own.merge(primary) { _, new in new }
      tile["primary"] = own
      root["tile"] = tile
    }
    if var tile = root["tile"] as? [String: Any] {
      editTile(&tile)
      root["tile"] = tile
    }
    func part(_ key: String) throws -> Data { try JSONSerialization.data(withJSONObject: try XCTUnwrap(root[key])) }
    return LevelDevice(
      design: try JSONDecoder.widget().decode(WidgetDesign.self, from: part("design")),
      tile: try XCTUnwrap(WatchTilesWire.decodeTile(root["tile"])), values: values,
      commands: try JSONDecoder().decode([String: WidgetCommand].self, from: part("commands")),
      controls: try JSONDecoder().decode([String: WidgetControl].self, from: part("controls")), label: label, slot: slot)
  }

  private func draw(_ device: LevelDevice, _ cell: LevelCell, width: Double = 170, height: Double? = nil) -> WidgetDraw {
    LevelInterpreter.draw(device, cell: cell, width: width, height: height, locale: Locale(identifier: "en_US"), languages: ["en"])
  }

  /// Every node of a draw tree, parent first.
  private func nodes(_ draw: WidgetDraw) -> [WidgetDraw] {
    switch draw {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [draw] + children.flatMap(nodes)
    case .button(_, _, let face): return [draw] + nodes(face)
    case .slot(_, let inner): return [draw] + nodes(inner)
    default: return [draw]
    }
  }

  private func buttons(_ draw: WidgetDraw) -> [(WidgetAction, WidgetCommand?, WidgetDraw)] {
    nodes(draw).compactMap { if case .button(let action, let command, let face) = $0 { return (action, command, face) } else { return nil } }
  }

  /// The buttons that are not a stepper's `-` / `+`: the actions of the design.
  private func actions(_ draw: WidgetDraw) -> [(WidgetAction, WidgetCommand?, WidgetDraw)] {
    buttons(draw).filter { Set(iconKeys($0.2)).isDisjoint(with: ["minus", "plus"]) }
  }

  private func texts(_ draw: WidgetDraw) -> [String] {
    nodes(draw).compactMap { if case .text(let text, _, _, _, _, _, _) = $0 { return text } else { return nil } }
  }

  private func iconKeys(_ draw: WidgetDraw) -> [String] {
    nodes(draw).compactMap { if case .icon(let key, _, _) = $0 { return key } else { return nil } }
  }

  func testPrimaryIsOneRunButtonWithTheCatalogueIcon() throws {
    let light = try Self.device("light", slot: "slot-1")
    let found = actions(draw(light, .row))
    XCTAssertEqual(found.count, 1)
    XCTAssertEqual(found[0].0, .deviceRun)
    XCTAssertEqual(found[0].1?.slot, "slot-1")
    XCTAssertTrue(iconKeys(found[0].2).contains(LevelActionIcons.key("turnOff")))
    XCTAssertEqual(LevelActionIcons.key("turnOff"), "power")
  }

  func testAPrimaryThatNeedsInputOrRunsOnTheClientOpensTheDeviceAndNeverRuns() throws {
    for flag in ["needsInput", "local"] {
      let light = try Self.device("light", slot: "slot-1", primary: [flag: true])
      for cell in [LevelCell.row, .small, .tap] {
        let found = actions(draw(light, cell))
        XCTAssertEqual(found.count, 1, "\(flag) \(cell)")
        XCTAssertEqual(found[0].0, .deviceOpen, "\(flag) \(cell)")
        XCTAssertEqual(found[0].1?.action, LevelData.openAction, "\(flag) \(cell)")
      }
    }
  }

  func testNoPrimaryMeansNoButton() throws {
    let station = try Self.device("station")
    XCTAssertTrue(buttons(draw(station, .row)).isEmpty)
    XCTAssertTrue(buttons(draw(station, .small)).isEmpty)
  }

  func testAConfirmedPrimaryOpensTheDeviceInsteadOfRunning() throws {
    let lock = try Self.device("lock")
    let found = actions(draw(lock, .row))
    XCTAssertEqual(found.count, 1)
    XCTAssertEqual(found[0].0, .deviceOpen)
    XCTAssertEqual(found[0].1?.action, LevelData.openAction)
  }

  func testAGatedPrimaryDrawsNoButton() throws {
    XCTAssertTrue(actions(draw(try Self.device("light", gated: true), .row)).isEmpty)
  }

  func testACoverShowsEveryActionItHas() throws {
    let cover = try Self.device("cover")
    let found = actions(draw(cover, .row, width: 364))
    XCTAssertEqual(found.count, 3)
    XCTAssertEqual(Set(found.compactMap { $0.1?.action }).count, 3)
    XCTAssertEqual(iconKeys(.stack(axis: .row, space: .none, align: .start, box: DrawBox(), children: found.map { $0.2 })).count, 3)
  }

  func testTheTapCellStacksTheIconAboveACentredName() throws {
    guard case .button(_, _, .stack(.column, _, .center, _, let children)) = draw(try Self.device("light"), .tap) else {
      return XCTFail("the tap cell is a centred column inside its button")
    }
    guard case .stack(_, _, _, _, let tile) = children[0], case .icon? = tile.first, case .text("Desk light", _, _, _, _, _, _) = children[1] else {
      return XCTFail("the icon tile, then the name")
    }
  }

  func testTheSmallCellReadsHeadlineNameState() throws {
    let sensor = try Self.device("sensor")
    guard case .stack(_, _, _, _, let lines) = draw(sensor, .small) else { return XCTFail("a stack") }
    let order = lines.compactMap { line -> String? in if case .text(let text, _, _, _, _, _, _) = line { return text } else { return nil } }
    XCTAssertEqual(order, ["21.4°", "Room 2", "Normal"])
  }

  func testTheLabelOverridesTheDesignName() throws {
    let plain = try Self.device("light")
    let placed = try Self.device("light", label: "Reading lamp")
    XCTAssertTrue(texts(draw(plain, .row)).contains("Desk light"))
    XCTAssertTrue(texts(draw(placed, .row)).contains("Reading lamp"))
    XCTAssertFalse(texts(draw(placed, .row)).contains("Desk light"))
  }

  func testRowIsHeadSpacerActionsWhenThereAreActions() throws {
    let light = try Self.device("light")
    guard case .stack(_, _, _, _, let levels) = draw(light, .row) else { return XCTFail("a row is a stack") }
    // Head, the spacer that pins the foot to the bottom, then the state with the actions beside it.
    XCTAssertEqual(levels.count, 3)
  }

  func testTheTapCellRunsThePrimaryAsAWhole() throws {
    let light = try Self.device("light")
    guard case .button(let action, _, let face) = draw(light, .tap) else { return XCTFail("the tap cell is one button") }
    XCTAssertEqual(action, .deviceRun)
    XCTAssertEqual(texts(face), ["Desk light"])
    XCTAssertTrue(buttons(draw(try Self.device("station"), .tap)).isEmpty)
  }

  func testAnActionKeepsIconOnlyBeforeItDrops() throws {
    let cover = try Self.device("cover")
    let wide = draw(cover, .small, width: 364)
    XCTAssertEqual(buttons(wide).flatMap { texts($0.2) }.count, 3)
    // Narrow: the labels go first, the three actions stay, and each keeps its label as the accessibility label.
    let narrow = draw(cover, .small, width: 110)
    XCTAssertEqual(buttons(narrow).count, 3)
    XCTAssertTrue(buttons(narrow).flatMap { texts($0.2) }.isEmpty)
    let labels = buttons(narrow).compactMap { face -> String? in
      if case .stack(_, _, _, let box, _) = face.2 { return box.accessibility } else { return nil }
    }
    XCTAssertEqual(Set(labels), ["Open", "Stop", "Close"])
  }

  func testAMissingTreeIsTheNotice() throws {
    let light = try Self.device("light")
    let bare = try JSONDecoder.widget().decode(
      WidgetDesign.self, from: Data(#"{"version":2,"id":"d","name":"X","families":["s"],"sources":[],"sizes":{"s":{"kind":"spacer"}}}"#.utf8))
    guard case .notice = draw(LevelDevice(design: bare, tile: light.tile), .row) else { return XCTFail("a design with no row tree is a notice") }
  }

  func testAnUnknownNodeIsTheNoticeNeverACrash() throws {
    let json = #"{"version":2,"id":"d","name":"X","families":["row"],"sources":[],"sizes":{"row":{"kind":"hologram"}}}"#
    let design = try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(json.utf8))
    let tile = try Self.device("light").tile
    XCTAssertNotNil(draw(LevelDevice(design: design, tile: tile), .row))
  }

  func testTheStationDrawsItsGroupsAsBoxes() throws {
    var values: [String: WidgetValue] = [:]
    values["windSpeed"] = WidgetValue(value: .number(3), display: WidgetValueDisplay(unit: "m/s", precision: 0))
    let station = try Self.device("station", values: values)
    let full = texts(draw(station, .mediumFull, width: 364))
    XCTAssertTrue(full.contains("Wind"))
    let strip = draw(station, .mediumStrip, width: 364)
    XCTAssertLessThanOrEqual(nodes(strip).filter { if case .stack(.column, _, _, let box, _) = $0 { return box.fill == .neutralFill } else { return false } }.count, 3)
  }

  func testAnUnreadReadingIsADashNeverANumber() throws {
    let station = try Self.device("station")
    let full = texts(draw(station, .mediumFull, width: 364))
    XCTAssertTrue(full.contains(WidgetFormatter.dash))
    XCTAssertFalse(full.contains("0"))
  }

  func testCellsKeepAFixedHeightRatio() {
    let grid = LevelGrid(width: 338, height: 354, columns: 2, rows: 4)
    XCTAssertEqual(grid.cellHeight(.mediumFull), 2 * grid.unit + LevelGrid.spacing, accuracy: 0.001)
    for cell in [LevelCell.small, .mediumStrip, .row, .tap] { XCTAssertEqual(grid.cellHeight(cell), grid.unit, accuracy: 0.001) }
  }

  func testTheRowValueSitsOnTheSecondLineAndTheNameKeepsTheFullWidth() throws {
    let climate = try Self.device("climate")
    let width = LevelGrid(width: 338, height: 354, columns: 2, rows: 4).cellWidth()
    let row = draw(climate, .row, width: width, height: 77.5)
    // Beside its buttons the state keeps its word alone; a row wide enough for both has the value after it, never at the right.
    XCTAssertTrue(texts(row).contains("Heating"), "\(texts(row))")
    let wide = draw(climate, .row, width: 260, height: 77.5)
    XCTAssertTrue(texts(wide).contains("Heating · 20.5°"), "\(texts(wide))")
    XCTAssertFalse(texts(row).contains("20.5°") || texts(wide).contains("20.5°"), "no value at the right")
    // The head row is the icon and the titles only; the name has the whole room next to the icon.
    guard case .stack(_, _, _, _, let levels) = row, case .stack(.row, _, _, _, let head) = levels[0] else { return XCTFail("a head row") }
    XCTAssertEqual(head.count, 2)
    let room = width - 16 - 20 - 8
    XCTAssertLessThanOrEqual(LevelFit.textWidth("Room 2 climate", points: 13), room)
  }

  func testRowAndSmallEndWithTheActionsAfterASpacer() throws {
    for (name, cell) in [("light", LevelCell.row), ("light", .small), ("cover", .row)] {
      guard case .stack(_, _, _, _, let children) = draw(try Self.device(name), cell, width: 153, height: 77.5) else { return XCTFail("a stack") }
      guard case .button = children.last, case .spacer = children[children.count - 2] else {
        // The strip is a row of buttons: its last child is the row, the one before is the spacer that pins it down.
        // A row's foot starts with the state line; a small tile's strip is buttons only.
        guard case .stack(.row, _, _, _, let buttons) = children.last, case .button = buttons.last, case .spacer = children[children.count - 2]
        else { return XCTFail("\(name) \(cell): strip not pinned to the bottom") }
        continue
      }
    }
  }
}

final class LevelFitTests: XCTestCase {
  private func meta(_ priority: Int?, keep: Bool = false) -> WidgetNodeMeta { WidgetNodeMeta(priority: priority, keep: keep, slot: nil) }

  func testTheHighestPriorityDropsFirstAndTiesFromTheEnd() {
    let pieces = [("a", meta(1)), ("b", meta(3)), ("c", meta(3)), ("k", meta(nil, keep: true))]
    XCTAssertEqual(LevelFit.fit(pieces, room: 35, spacing: 0) { _ in 10 }, ["a", "b", "k"])
    XCTAssertEqual(LevelFit.fit(pieces, room: 25, spacing: 0) { _ in 10 }, ["a", "k"])
  }

  func testAKeptPieceNeverDropsEvenWhenItDoesNotFit() {
    let pieces = [("a", meta(1)), ("k", meta(nil, keep: true))]
    XCTAssertEqual(LevelFit.fit(pieces, room: 5, spacing: 0) { _ in 10 }, ["k"])
  }
}
