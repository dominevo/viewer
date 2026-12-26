import XCTest

@testable import PushKitCore
@testable import WatchCore

/// A device whose state is not known keeps its controls (planning#1465): the hub sends both directions as `pair` with no
/// primary, and a level cell draws the two, neutral. The labels of the icon-only buttons are the hub's (`rowActions`).
final class LevelUnknownPairTests: XCTestCase {
  private static func words(_ text: String) -> [String: Any] { ["key": "vocab:test.\(text)", "params": [String: Any](), "text": text] }

  private static func action(_ id: String, _ label: String, confirm: Any = NSNull()) -> [String: Any] {
    ["id": id, "label": words(label), "confirm": confirm, "needsInput": false, "local": false]
  }

  /// The plug as the hub sends it while its state is unknown: muted, no primary, both directions.
  private func unknownPlug(pair: [[String: Any]]? = [action("turnOn", "Turn on"), action("turnOff", "Turn off")]) throws -> LevelDevice {
    try LevelInterpreterTests.device("plug", label: "Laundry room plug") { tile in
      tile["state"] = "unknown"
      tile["tone"] = "muted"
      tile["lit"] = false
      tile["stateText"] = Self.words("Unknown")
      tile["primary"] = NSNull()
      if let pair { tile["pair"] = pair }
    }
  }

  private func draw(_ device: LevelDevice, _ cell: LevelCell, width: Double = 153, height: Double? = nil) -> WidgetDraw {
    LevelInterpreter.draw(device, cell: cell, width: width, height: height, locale: Locale(identifier: "en_US"), languages: ["en"])
  }

  private func nodes(_ draw: WidgetDraw) -> [WidgetDraw] {
    switch draw {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [draw] + children.flatMap(nodes)
    case .button(_, _, let face): return [draw] + nodes(face)
    case .slot(_, let inner): return [draw] + nodes(inner)
    default: return [draw]
    }
  }

  private struct Face {
    let action: WidgetAction
    let command: WidgetCommand?
    let box: DrawBox
    let texts: [String]
    let icon: String?
  }

  private func faces(_ draw: WidgetDraw) -> [Face] {
    nodes(draw).compactMap { node in
      guard case .button(let action, let command, let face) = node, case .stack(_, _, _, let box, _) = face else { return nil }
      let texts = nodes(face).compactMap { item -> String? in if case .text(let text, _, _, _, _, _, _) = item { return text } else { return nil } }
      let icon = nodes(face).lazy.compactMap { item -> String? in if case .icon(let key, _, _) = item { return key } else { return nil } }.first
      return Face(action: action, command: command, box: box, texts: texts, icon: icon)
    }
  }

  // MARK: The pair

  func testThePairIsDecodedAndAKnownStateHasNone() throws {
    XCTAssertEqual(try unknownPlug().tile.pair.map(\.id), ["turnOn", "turnOff"])
    XCTAssertTrue(try LevelInterpreterTests.device("plug").tile.pair.isEmpty)
    // Fewer than two directions is no pair.
    XCTAssertTrue(try unknownPlug(pair: [Self.action("turnOn", "Turn on")]).tile.pair.isEmpty)
  }

  func testAnUnknownRowDrawsBothDirectionsIconOnlyAndNeutral() throws {
    let found = faces(draw(try unknownPlug(), .row))
    XCTAssertEqual(found.map { $0.command?.action }, ["turnOn", "turnOff"])
    XCTAssertTrue(found.allSatisfy { $0.action == .deviceRun })
    XCTAssertTrue(found.allSatisfy { $0.texts.isEmpty && $0.box.width == LevelRowCell.buttonWidth })
    XCTAssertEqual(found.map(\.box.accessibility), ["Turn on", "Turn off"])
    XCTAssertEqual(found.map(\.icon), ["power", "power-off"], "the two directions are told apart by eye")
    XCTAssertTrue(found.allSatisfy { $0.box.fill == .neutralFill && !$0.box.dim }, "neither direction is selected, neither is dimmed")
  }

  func testTheSmallAndTheWideCellsDrawBothDirectionsToo() throws {
    for cell in [LevelCell.small, .mediumStrip, .mediumFull] {
      let found = faces(draw(try unknownPlug(), cell, width: cell == .small ? 153 : 314, height: 138))
      XCTAssertEqual(found.map { $0.command?.action }, ["turnOn", "turnOff"], "\(cell)")
      XCTAssertTrue(found.allSatisfy { $0.box.fill == .neutralFill }, "\(cell)")
    }
  }

  func testADirectionThatAsksFirstStillOpensTheDeviceWithItsConfirmation() throws {
    let asks = try unknownPlug(pair: [Self.action("turnOn", "Turn on", confirm: "unlock"), Self.action("turnOff", "Turn off")])
    let found = faces(draw(asks, .row))
    XCTAssertEqual(found.map(\.action), [.deviceOpen, .deviceRun])
    XCTAssertEqual(found.first?.command?.confirm, "unlock")
  }

  func testAHubWithoutAPairKeepsTodaysUnknownTile() throws {
    let old = try unknownPlug(pair: nil)
    XCTAssertTrue(faces(draw(old, .row)).isEmpty)
    guard case .stack = draw(old, .tap, width: 72.5) else { return XCTFail("an inert cell, not a button") }
  }

  func testTheCompactCellOfAnUnknownPairOpensTheDevice() throws {
    guard case .button(let action, let command, _) = draw(try unknownPlug(), .tap, width: 72.5) else { return XCTFail("one target") }
    XCTAssertEqual(action, .deviceOpen)
    XCTAssertEqual(command?.action, LevelData.openAction)
  }

  // MARK: The state's place

  func testARowWithNoButtonKeepsItsStateAtTheBottomLikeEveryOtherRow() throws {
    for device in [try unknownPlug(pair: nil), try LevelInterpreterTests.device("sensor")] {
      guard case .stack(_, _, _, _, let levels) = draw(device, .row, height: 77.5) else { return XCTFail("a cell") }
      XCTAssertEqual(levels.count, 3)
      guard case .spacer = levels[1] else { return XCTFail("the foot is pinned by a spacer, not packed under the name") }
      // The state is as tall as a button would be, so its line is level with the rows that have one.
      guard case .stack(.row, _, _, _, let foot) = levels[2], case .stack(_, _, _, let box, _) = foot[0] else { return XCTFail("a foot") }
      XCTAssertEqual(box.height, 25)
    }
  }

  // MARK: The spoken labels

  private func steppedLight(labelled: Bool) throws -> LevelDevice {
    try LevelInterpreterTests.device("light") { tile in
      guard labelled else { return }
      tile["rowActions"] = [
        [
          "id": "setLevel",
          "parts": [
            [
              "type": "stepper", "command": ["via": "run", "action": "setLevel"], "value": 60, "min": 0, "max": 100, "step": 10, "unit": "%",
              "minus": ["label": Self.words("Less"), "icon": "minus"], "plus": ["label": Self.words("More"), "icon": "plus"],
            ] as [String: Any]
          ],
        ] as [String: Any]
      ]
    }
  }

  func testTheRowLabelsAreDecodedPerButton() throws {
    let tile = try steppedLight(labelled: true).tile
    XCTAssertEqual(tile.rowLabel("setLevel", .minus), "Less")
    XCTAssertEqual(tile.rowLabel("setLevel", .plus), "More")
    XCTAssertNil(tile.rowLabel("setSpeed", .minus))
    // Only a stepper that runs a tile action is read: every other part carries its label on the button a cell draws.
    let parts: [[String: Any]] = [
      ["type": "action", "command": ["via": "run", "action": "stop"], "label": Self.words("Stop"), "icon": "square"],
      ["type": "stepper", "command": ["via": "control", "control": "latch"], "minus": ["label": Self.words("Less")], "plus": ["label": Self.words("More")]],
      ["type": "stepper", "command": ["via": "run", "action": "setVolume"], "minus": ["label": Self.words("Quieter")], "plus": ["label": "no words"]],
    ]
    let labels = WatchTilesWire.rowLabels([["id": "unit", "parts": parts] as [String: Any], "not a unit"])
    XCTAssertEqual(labels, [WatchTileRowLabel(action: "setVolume", part: .minus, label: "Quieter")])
  }

  func testAMalformedEntryAmongGoodOnesIsLeftOutAndThePairStands() throws {
    let good = [Self.action("turnOn", "Turn on"), Self.action("turnOff", "Turn off")]
    let broken: [String: Any] = ["id": "", "label": Self.words("Nothing")]
    let mixed = try unknownPlug(pair: [good[0], broken, good[1]])
    XCTAssertEqual(mixed.tile.pair.map(\.id), ["turnOn", "turnOff"])
    XCTAssertEqual(faces(draw(mixed, .row)).map { $0.command?.action }, ["turnOn", "turnOff"])
    // One good direction beside a broken one is no pair: a lone direction would read as the state's toggle.
    XCTAssertTrue(try unknownPlug(pair: [good[0], broken]).tile.pair.isEmpty)
  }

  func testAPairOfThreeAndOfFourDrawsEveryDirectionWithItsOwnGlyph() throws {
    let three = try unknownPlug(pair: [Self.action("open", "Open"), Self.action("stop", "Stop"), Self.action("close", "Close")])
    XCTAssertEqual(faces(draw(three, .row)).map(\.icon), ["arrow-up", "square", "arrow-down"])
    let alarm = try LevelInterpreterTests.device("alarm")
    let found = faces(draw(alarm, .row))
    XCTAssertEqual(found.map(\.icon), ["shield", "house", "moon", "shield-off"])
    XCTAssertEqual(found.map(\.box.accessibility), ["Arm away", "Arm home", "Arm night", "Disarm"])
    XCTAssertTrue(found.allSatisfy { $0.box.width == LevelRowCell.buttonWidth && $0.box.fill == .neutralFill })
    // Disarm asks first: it opens the device with its confirmation, the three that arm run.
    XCTAssertEqual(found.map(\.action), [.deviceRun, .deviceRun, .deviceRun, .deviceOpen])
    XCTAssertEqual(found.last?.command?.confirm, "disarm")
  }

  func testTheStepperButtonsSpeakTheHubsWordsInEveryCell() throws {
    for (cell, width) in [(LevelCell.row, 153.0), (.small, 153), (.mediumFull, 314)] {
      let spoken = faces(draw(try steppedLight(labelled: true), cell, width: width, height: 138)).compactMap(\.box.accessibility)
      XCTAssertTrue(spoken.contains("Less") && spoken.contains("More"), "\(cell): \(spoken)")
    }
  }

  func testAHubThatNamesNoRowActionLeavesTheStepperUnlabelled() throws {
    let found = faces(draw(try steppedLight(labelled: false), .row))
    XCTAssertEqual(found.filter { $0.box.accessibility == nil }.count, 2, "no words are written here for it")
  }
}
