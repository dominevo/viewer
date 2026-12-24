import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The look of a level cell (planning#1422): the name on up to two lines, the icon tile and the primary button solid in the
/// tile's own tone when the hub says the tile is lit, an outlined tile otherwise, a dashed one for a state that is not known.
final class LevelLookTests: XCTestCase {
  private func device(_ name: String, lit: Bool?, label: String? = nil, edit: @escaping (inout [String: Any]) -> Void = { _ in }) throws -> LevelDevice {
    try LevelInterpreterTests.device(name, label: label) { tile in
      tile["lit"] = lit
      edit(&tile)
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

  private func boxes(_ draw: WidgetDraw) -> [DrawBox] {
    nodes(draw).compactMap { if case .stack(_, _, _, let box, _) = $0 { return box } else { return nil } }
  }

  /// The icon tile: the one square box with a fixed side that holds the device's icon.
  private func tile(_ draw: WidgetDraw) throws -> (box: DrawBox, ink: DrawInk) {
    let found = nodes(draw).compactMap { node -> (DrawBox, DrawInk)? in
      guard case .stack(_, _, _, let box, let children) = node, box.width != nil, box.width == box.height, children.count == 1,
        case .icon(_, _, let ink) = children[0]
      else { return nil }
      return (box, ink)
    }
    return try XCTUnwrap(found.first, "no icon tile")
  }

  /// Each button's face box with the icon it shows and its texts.
  private func faces(_ draw: WidgetDraw) -> [(box: DrawBox, icon: String?, texts: [String])] {
    nodes(draw).compactMap { node in
      guard case .button(_, _, let face) = node, case .stack(_, _, _, let box, _) = face else { return nil }
      let inner = nodes(face)
      let icon = inner.lazy.compactMap { item -> String? in if case .icon(let key, _, _) = item { return key } else { return nil } }.first
      let texts = inner.compactMap { item -> String? in if case .text(let text, _, _, _, _, _) = item { return text } else { return nil } }
      return (box, icon, texts)
    }
  }

  private func lines(of name: String, in draw: WidgetDraw) -> Int? {
    nodes(draw).lazy.compactMap { node -> Int? in
      if case .text(name, _, _, _, let lines, _) = node { return lines } else { return nil }
    }.first
  }

  // MARK: The name

  func testTheNameTakesUpToTwoLinesInTheRowTheSmallAndTheTapCell() throws {
    let light = try device("light", lit: true, label: "Kitchen ceiling light")
    for cell in [LevelCell.row, .small, .tap] {
      XCTAssertEqual(lines(of: "Kitchen ceiling light", in: draw(light, cell)), 2, "\(cell)")
    }
  }

  func testASmallCellTooShortForTwoLinesKeepsTheNameOnOne() throws {
    let light = try device("light", lit: true, label: "Kitchen ceiling light")
    XCTAssertEqual(lines(of: "Kitchen ceiling light", in: draw(light, .small, height: 110)), 1)
    XCTAssertEqual(lines(of: "Kitchen ceiling light", in: draw(light, .small, height: 138)), 2)
  }

  // MARK: The row

  func testTheRowButtonsAreIconOnlyAndTheStateSitsBesideThem() throws {
    let cover = try device("cover", lit: true)
    let drawn = draw(cover, .row)
    let found = faces(drawn)
    // Open, stop, close and the position's stepper: five do not fit at the usual width, so they are drawn narrower, all five.
    XCTAssertEqual(found.map(\.icon), ["arrow-up", "square", "arrow-down", "minus", "plus"])
    XCTAssertTrue(found.allSatisfy { $0.texts.isEmpty })
    XCTAssertEqual(Array(found.compactMap(\.box.accessibility).prefix(3)), ["Open", "Stop", "Close"])
    let width = try XCTUnwrap(found.first?.box.width)
    XCTAssertTrue(found.allSatisfy { $0.box.width == width })
    XCTAssertTrue((LevelRowCell.narrowButtonWidth...LevelRowCell.buttonWidth).contains(width), "\(width)")
    // The five, their gaps and the gap after the state's place stay inside the cell's padding.
    XCTAssertLessThanOrEqual(5 * width + 5 * 4, 153 - 16)
    // A row with room keeps the usual width.
    XCTAssertTrue(faces(draw(try device("plug", lit: true), .row)).allSatisfy { $0.box.width == LevelRowCell.buttonWidth })
    guard case .stack(_, _, _, _, let levels) = drawn, case .stack(.row, _, _, _, let foot)? = levels.last else { return XCTFail("a foot row") }
    let texts = nodes(foot[0]).compactMap { node -> String? in if case .text(let text, _, _, _, _, _) = node { return text } else { return nil } }
    XCTAssertEqual(texts, [], "five controls leave no room for the word; it is spoken")
    XCTAssertEqual(nodes(draw(try device("plug", lit: true), .row)).compactMap { node -> String? in
      if case .text(let text, .label, _, _, _, _) = node { return text } else { return nil }
    }, ["Off"])
  }

  func testTheValueTheRowDoesNotDrawIsStillSpoken() throws {
    let cover = try device("cover", lit: true)
    let spoken = boxes(draw(cover, .row)).compactMap(\.accessibility)
    // The design binds the position reading, formatted by the widget formatter.
    XCTAssertTrue(spoken.contains { $0.hasPrefix("Open · 70") && $0.hasSuffix("%") }, "\(spoken)")
  }

  func testARowWithNoButtonKeepsItsValueBesideTheState() throws {
    let sensor = try device("sensor", lit: false)
    let texts = nodes(draw(sensor, .row)).compactMap { node -> String? in
      if case .text(let text, _, _, _, _, _) = node { return text } else { return nil }
    }
    XCTAssertTrue(texts.contains("Normal · 21.4°"), "\(texts)")
  }

  func testTheTapCellSpeaksTheNameTheStateAndTheValue() throws {
    let light = try device("light", lit: true)
    guard case .button(_, _, .stack(_, _, _, let box, _)) = draw(light, .tap) else { return XCTFail("one button") }
    let spoken = try XCTUnwrap(box.accessibility)
    XCTAssertTrue(spoken.hasPrefix("Desk light, On · 60") && spoken.hasSuffix("%"), spoken)
  }

  func testARowTooShortForTwoLinesKeepsTheNameOnOne() throws {
    let cover = try device("cover", lit: true)
    func lines(_ height: Double) -> [Int] {
      nodes(LevelInterpreter.draw(cover, cell: .row, width: 153, height: height, locale: Locale(identifier: "en"), languages: ["en"]))
        .compactMap { node -> Int? in if case .text(_, .title, _, _, let lines, _) = node { return lines } else { return nil } }
    }
    XCTAssertEqual(lines(60), [1], "the compact Medium of a narrow phone")
    XCTAssertEqual(lines(65), [2])
    XCTAssertEqual(lines(77.5), [2])
  }

  // MARK: The colour

  func testALitTileIsSolidInItsToneAndSoIsThePrimaryOnly() throws {
    let light = try device("light", lit: true)
    for cell in [LevelCell.row, .small] {
      let drawn = draw(light, cell)
      let icon = try tile(drawn)
      XCTAssertEqual(icon.box.fill, .fill(.primary), "\(cell)")
      XCTAssertEqual(icon.ink, .onFill(.primary, muted: false), "\(cell)")
      XCTAssertNil(icon.box.outline, "\(cell)")
      let found = faces(drawn)
      XCTAssertEqual(found.filter { $0.box.fill == .fill(.primary) }.map(\.icon), ["power"], "\(cell)")
      XCTAssertTrue(found.filter { $0.icon != "power" }.allSatisfy { $0.box.fill == .neutralFill }, "\(cell)")
    }
    XCTAssertEqual(try tile(draw(light, .tap)).box.fill, .fill(.primary))
  }

  func testTheToneIsTheTilesOwnNotAlwaysTheSame() throws {
    XCTAssertEqual(try tile(draw(try device("cover", lit: true), .row)).box.fill, .fill(.primary))
    XCTAssertEqual(try tile(draw(try device("lock", lit: true), .row)).box.fill, .fill(.success))
    let cool = try device("climate", lit: true) { $0["tone"] = "info" }
    let drawn = draw(cool, .small)
    XCTAssertEqual(try tile(drawn).box.fill, .fill(.info))
    XCTAssertEqual(faces(drawn).filter { $0.box.fill == .fill(.info) }.map(\.icon), ["power"])
  }

  func testAnOpenCoverFillsCloseAndStillShowsEveryAction() throws {
    let cover = try device("cover", lit: true)
    let found = faces(draw(cover, .row))
    XCTAssertEqual(found.map(\.icon), ["arrow-up", "square", "arrow-down", "minus", "plus"])
    XCTAssertEqual(found.filter { $0.box.fill == .fill(.primary) }.map(\.icon), ["arrow-down"])
  }

  func testADeviceThatIsOffHasAnOutlinedTileAndNeutralButtons() throws {
    let plug = try device("plug", lit: false) { $0["tone"] = "muted" }
    let drawn = draw(plug, .row)
    let icon = try tile(drawn)
    XCTAssertEqual(icon.box.fill, .surface)
    XCTAssertEqual(icon.box.outline, .subtle)
    XCTAssertFalse(icon.box.dashed)
    XCTAssertEqual(icon.ink, .muted)
    XCTAssertTrue(faces(drawn).allSatisfy { $0.box.fill == .neutralFill })
  }

  func testAnUnknownStateIsDashedNeverTheOutlineOfOff() throws {
    let unknown = try device("plug", lit: false) {
      $0["tone"] = "muted"
      $0["state"] = "unknown"
    }
    for cell in [LevelCell.row, .small, .tap] {
      let icon = try tile(draw(unknown, cell))
      XCTAssertTrue(icon.box.dashed, "\(cell)")
      XCTAssertEqual(icon.box.outline, .subtle, "\(cell)")
      XCTAssertEqual(icon.ink, .subtle, "\(cell)")
    }
    // Its controls are drawn as they were, not dimmed and not removed.
    let found = faces(draw(unknown, .row))
    XCTAssertEqual(found.count, 1)
    XCTAssertFalse(found[0].box.dim)
  }

  func testAMutedToneIsNeverFilledWhateverTheFlagSays() throws {
    let plug = try device("plug", lit: true) { $0["tone"] = "muted" }
    XCTAssertEqual(try tile(draw(plug, .row)).box.fill, .surface)
  }

  func testAHubThatDoesNotSayLitKeepsTheToneAsAnInkAndFillsNothing() throws {
    let light = try device("light", lit: nil)
    let drawn = draw(light, .row)
    let icon = try tile(drawn)
    XCTAssertEqual(icon.box.fill, .surface)
    XCTAssertEqual(icon.ink, .role(.primary))
    XCTAssertEqual(icon.box.outline, .role(.primary))
    XCTAssertTrue(faces(drawn).allSatisfy { $0.box.fill == .neutralFill })
  }

  func testTheTileReadsLitOffTheWire() throws {
    XCTAssertEqual(try device("light", lit: true).tile.lit, true)
    XCTAssertEqual(try device("light", lit: false).tile.lit, false)
    XCTAssertNil(try device("light", lit: nil).tile.lit)
  }
}
