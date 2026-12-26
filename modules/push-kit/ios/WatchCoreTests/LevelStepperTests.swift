import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The level stepper (planning#1417): a slider is drawn as `-` / `+`, computed from the value it binds, clamped to its range,
/// stamped with the hub, and disabled when the hub sent no value. The deep link carries the confirmation word.
final class LevelStepperTests: XCTestCase {
  private func draw(_ device: LevelDevice, _ cell: LevelCell, width: Double = 170) -> WidgetDraw {
    LevelInterpreter.draw(device, cell: cell, width: width, height: nil, locale: Locale(identifier: "en_US"), languages: ["en"])
  }

  private func nodes(_ draw: WidgetDraw) -> [WidgetDraw] {
    switch draw {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [draw] + children.flatMap(nodes)
    case .button(_, _, let face): return [draw] + nodes(face)
    case .slot(_, let inner): return [draw] + nodes(inner)
    default: return [draw]
    }
  }

  /// The stepper's buttons, as `(icon, command)` in draw order.
  private func stepper(_ draw: WidgetDraw) -> [(String, WidgetCommand?)] {
    nodes(draw).compactMap { node in
      guard case .button(_, let command, let face) = node else { return nil }
      let icon = nodes(face).compactMap { if case .icon(let key, _, _) = $0 { return key } else { return nil } }.first
      return icon.flatMap { ["minus", "plus"].contains($0) ? ($0, command) : nil }
    }
  }

  private func level(_ value: Double?, cell: LevelCell = .row) throws -> [(String, WidgetCommand?)] {
    let device = try LevelInterpreterTests.device("light", slot: "hub-a") { tile in
      guard var secondary = tile["secondary"] as? [[String: Any]], !secondary.isEmpty else { return }
      secondary[0]["value"] = value ?? NSNull()
      tile["secondary"] = secondary
    }
    return stepper(draw(device, cell, width: cell == .row ? 364 : 170))
  }

  func testAStepperStepsFromTheValueByTheButtonStepAndStampsTheHub() throws {
    let found = try level(60)
    XCTAssertEqual(found.map { $0.0 }, ["minus", "plus"])
    XCTAssertEqual(found[0].1?.operand, .number(50))
    XCTAssertEqual(found[1].1?.operand, .number(70))
    XCTAssertEqual(found[0].1?.slot, "hub-a")
    XCTAssertEqual(found[0].1?.action, "setLevel")
  }

  func testAStepperClampsToTheRange() throws {
    XCTAssertEqual(try level(95)[1].1?.operand, .number(100))
    XCTAssertEqual(try level(4)[0].1?.operand, .number(0))
  }

  func testAStepperWithNoValueIsNotDrawn() throws {
    XCTAssertTrue(try level(nil).isEmpty)
    XCTAssertTrue(try level(nil, cell: .small).isEmpty)
  }

  func testASmallCellCarriesOneStepperAtMost() throws {
    XCTAssertEqual(try level(60, cell: .small).count, 2)
  }

  func testADeepLinkCarriesAKnownConfirmWordAndLeavesAnUnknownOneOut() throws {
    let ref = WidgetCommandRef.device(103)
    let known = WidgetCommand(ref: ref, action: "device.open", confirm: "garage-close")
    XCTAssertEqual(WidgetDeepLink.url(for: known, scheme: "app")?.query, "confirm=garage-close")
    let unknown = WidgetCommand(ref: ref, action: "device.open", confirm: "self-destruct")
    XCTAssertNil(WidgetDeepLink.url(for: unknown, scheme: "app")?.query)
  }

  func testEveryConfirmWordTheHubNamesHasADeepLinkWord() {
    XCTAssertEqual(LevelData.confirmWord(.garageClose), "garage-close")
    XCTAssertEqual(LevelData.confirmWord(.siren), "siren")
    XCTAssertNil(LevelData.confirmWord(.other))
  }

  // MARK: The Device widget's M cell (planning#1417)

  private func medium(values: [String: WidgetValue] = [:]) throws -> WidgetDraw {
    draw(try LevelInterpreterTests.device("light", values: values, slot: "hub-a"), .mediumFull, width: 314)
  }

  private func text(_ draw: WidgetDraw) -> [String] {
    nodes(draw).compactMap { if case .text(let text, _, _, _, _, _, _) = $0 { return text } else { return nil } }
  }

  private func boxes(_ draw: WidgetDraw) -> [DrawBox] {
    nodes(draw).compactMap { if case .stack(_, _, _, let box, _) = $0 { return box } else { return nil } }
  }

  func testTheValueBoxesOfAMediumCellNeverStretchToTheHeight() throws {
    let drawn = try medium(values: ["power": WidgetValue(value: .number(12), display: WidgetValueDisplay(unit: " W", precision: 0))])
    let filled = boxes(drawn).filter { $0.fill == .neutralFill && $0.corner == .control && $0.height == nil && $0.grow }
    XCTAssertFalse(filled.isEmpty, "the box is drawn")
    XCTAssertTrue(filled.allSatisfy { !$0.stretch }, "a box keeps its natural height; the spare room stays empty")
  }

  func testTheMediumCellsStepperIsTheCompactNeutralOne() throws {
    let found = stepper(try medium())
    XCTAssertEqual(found.map { $0.0 }, ["minus", "plus"])
    // The icon tile is a fixed square too; it is not a button.
    let fixed = boxes(try medium()).filter { $0.width != nil && $0.width != LevelRowCell.tileSide }
    XCTAssertEqual(fixed.count, 2, "two icon-only buttons of a fixed width, as in a grid cell")
    XCTAssertTrue(fixed.allSatisfy { $0.fill == .neutralFill })
  }

  func testTheMediumHeaderCarriesTheStateLine() throws {
    XCTAssertTrue(text(try medium()).contains("On"), "the M design binds tile.stateText under the name")
  }

  func testAValueThatReadsNullDrawsNoBoxAndNoDash() throws {
    let none = text(try medium())
    XCTAssertFalse(none.contains(WidgetFormatter.dash))
    XCTAssertFalse(none.contains("Power") || none.contains("Signal"), "an unread value draws nothing, label included")
    let read = text(try medium(values: ["power": WidgetValue(value: .number(12), display: WidgetValueDisplay(unit: " W", precision: 0))]))
    XCTAssertTrue(read.contains { $0.hasPrefix("12") }, "\(read)")
  }

  // MARK: The value between the buttons (planning#1417)

  /// `[minus, value, plus]` per stepper row of an M draw: the draw order of its buttons and the texts between them.
  private func stepperRows(_ draw: WidgetDraw) -> [[String]] {
    nodes(draw).compactMap { node in
      guard case .stack(.row, _, _, _, let children) = node else { return nil }
      let marks = children.map { child -> String in
        switch child {
        case .button(_, _, let face):
          return nodes(face).compactMap { if case .icon(let key, _, _) = $0 { return key } else { return nil } }.first ?? "?"
        case .text(let text, _, _, _, _, _, _): return text
        default: return "_"
        }
      }
      return marks.first == "minus" && marks.last == "plus" ? marks : nil
    }
  }

  private func readLevel(_ device: String = "light", _ values: Double...) throws -> LevelDevice {
    try LevelInterpreterTests.device(device, slot: "hub-a") { tile in
      guard var secondary = tile["secondary"] as? [[String: Any]] else { return }
      for (index, value) in values.enumerated() where index < secondary.count { secondary[index]["value"] = value }
      tile["secondary"] = secondary
    }
  }

  func testTheMediumCellsStepperShowsTheFormattedValueBetweenItsButtons() throws {
    let rows = stepperRows(draw(try readLevel("light", 60), .mediumFull, width: 314))
    XCTAssertEqual(rows.count, 1)
    XCTAssertEqual(rows[0].count, 3, "\(rows)")
    XCTAssertEqual(rows[0].first, "minus")
    XCTAssertTrue(rows[0][1].hasPrefix("60"), "\(rows)")
    XCTAssertTrue(rows[0][1].contains("%"), "the value reads with its unit like a grid cell: \(rows)")
    XCTAssertEqual(rows[0].last, "plus")
  }

  func testAStepperWithNoValueDrawsNothing() throws {
    let device = try LevelInterpreterTests.device("light", slot: "hub-a") { tile in
      guard var secondary = tile["secondary"] as? [[String: Any]], !secondary.isEmpty else { return }
      secondary[0]["value"] = NSNull()
      tile["secondary"] = secondary
    }
    let rows = stepperRows(draw(device, .mediumFull, width: 314))
    XCTAssertTrue(rows.isEmpty, "no stepper row: \(rows)")
    XCTAssertTrue(stepper(draw(device, .mediumFull, width: 314)).isEmpty)
    // The generic `.controls` leaf is where an inert pair used to come back from: no stepper may be left in it.
    let leaves = nodes(draw(device, .mediumFull, width: 314)).compactMap { node -> [DrawControl]? in
      if case .controls(let drawn, _, _, _) = node { return drawn } else { return nil }
    }
    XCTAssertTrue(leaves.flatMap { $0 }.allSatisfy { if case .stepper = $0 { return false } else { return true } }, "an unread stepper leaks as a controls leaf: \(leaves)")
  }

  func testTwoSteppersOfAMediumCellEachKeepTheirValueWhole() throws {
    let rows = stepperRows(draw(try readLevel("light-two", 60, 30), .mediumFull, width: 314))
    XCTAssertEqual(rows.count, 2, "each stepper is a row of its own, stacked: \(rows)")
    XCTAssertTrue(rows[0][1].hasPrefix("60") && rows[1][1].hasPrefix("30"), "\(rows)")
  }

  func testTheFullMediumCellSpacesItsBlocksLikeTheGrid() throws {
    guard case .stack(.column, let space, _, _, _) = draw(try readLevel("light", 60), .mediumFull, width: 314) else {
      return XCTFail("the M cell is a column")
    }
    XCTAssertEqual(space, .m, "the vertical gap between header, stepper and boxes is the grid's")
  }

  func testAStepperWhoseCommandAsksFirstKeepsItsWordSoTheButtonOpensThePage() throws {
    let plain = try readLevel("light", 60)
    guard case .slider(let bind, let min, let max, let step, let buttonStep, let unit, let command)? = plain.controls["extra.level"] else {
      return XCTFail("the light's level is a slider")
    }
    let asks = WidgetCommand(ref: command.ref, action: command.action, operand: command.operand, guarded: command.guarded, slot: command.slot, confirm: "unlock")
    var controls = plain.controls
    controls["extra.level"] = .slider(valueBind: bind, min: min, max: max, step: step, buttonStep: buttonStep, unit: unit, command: asks)
    let device = LevelDevice(design: plain.design, tile: plain.tile, values: plain.values, commands: plain.commands, controls: controls, label: plain.label, slot: plain.slot)
    let buttons = nodes(draw(device, .mediumFull, width: 314)).compactMap { node -> (WidgetAction, WidgetCommand?)? in
      guard case .button(let action, let command, let face) = node, !stepperRows(face).isEmpty || nodes(face).contains(where: { if case .icon(let key, _, _) = $0 { return ["minus", "plus"].contains(key) } else { return false } }) else { return nil }
      return (action, command)
    }
    XCTAssertEqual(buttons.count, 2)
    for (action, command) in buttons {
      XCTAssertEqual(command?.confirm, "unlock")
      XCTAssertEqual(WidgetDeepLink.effectiveAction(action, command), .deviceOpen, "a step that asks first opens the page")
    }
  }
}
