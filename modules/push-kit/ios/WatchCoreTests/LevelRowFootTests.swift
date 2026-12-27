import XCTest

@testable import PushKitCore
@testable import WatchCore

/// What a row's foot draws (planning#1422): which controls, by the shape of the row, then how much of the state line fits beside
/// them (the value goes, the word scales, the word goes). A control is never dropped for a word, nothing is cut with an ellipsis.
final class LevelRowFootTests: XCTestCase {
  private static func words(_ text: String) -> [String: Any] { ["key": "vocab:test.\(text)", "params": [String: Any](), "text": text] }

  private func device(_ name: String, state: String? = nil, edit: (inout [String: Any]) -> Void = { _ in }) throws -> LevelDevice {
    try LevelInterpreterTests.device(name) { tile in
      if let state { tile["stateText"] = Self.words(state) }
      edit(&tile)
    }
  }

  private func nodes(_ draw: WidgetDraw) -> [WidgetDraw] {
    switch draw {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [draw] + children.flatMap(nodes)
    case .button(_, _, let face): return [draw] + nodes(face)
    case .slot(_, let inner): return [draw] + nodes(inner)
    default: return [draw]
    }
  }

  private struct Foot {
    /// The state line as drawn, nil when the word gave way; `shrinks` is whether it may scale before it is cut.
    let text: String?
    let shrinks: Bool
    let spoken: String?
    let icons: [String]
  }

  /// The foot of a row cell of the 390 pt phone's Large widget (153 pt wide) unless told otherwise.
  private func foot(_ device: LevelDevice, width: Double = 153) throws -> Foot {
    let drawn = LevelInterpreter.draw(device, cell: .row, width: width, height: 77.5, locale: Locale(identifier: "en_US"), languages: ["en"])
    guard case .stack(_, _, _, _, let levels) = drawn, case .stack(.row, _, _, _, let items)? = levels.last,
      case .stack(_, _, _, let box, let line)? = items.first
    else { throw XCTSkip("no foot") }
    var text: String?
    var shrinks = false
    if case .text(let value, _, _, _, _, let shrink, _)? = line.first { (text, shrinks) = (value, shrink) }
    let icons = items.dropFirst().flatMap(nodes).compactMap { node -> String? in if case .icon(let key, _, _) = node { return key } else { return nil } }
    return Foot(text: text, shrinks: shrinks, spoken: box.accessibility, icons: icons)
  }

  /// The thermostat switched off, as the hub sends it: known, not lit, its primary turns it on.
  private func off(_ word: String) throws -> LevelDevice {
    try device("climate", state: word) { tile in
      tile["state"] = "off"
      tile["tone"] = "muted"
      tile["lit"] = false
      tile["primary"] = ["id": "turnOn", "label": Self.words("Turn on"), "confirm": NSNull(), "needsInput": false, "local": false] as [String: Any]
    }
  }

  func testAThermalRowThatIsOnInTheNarrowCellIsItsStateWordAndItsStepperWhateverTheWord() throws {
    // The look does not follow the word's length: a short word would leave room for the primary, and it is still not drawn.
    for word in ["On", "Heating", "Riscaldamento"] {
      let found = try foot(try device("climate", state: word))
      XCTAssertEqual(found.icons, ["minus", "plus"], word)
      // The word is whole; the value follows it only where the room allows ("On"), and is spoken either way.
      XCTAssertEqual(found.text, word == "On" ? "On · 20.5°" : word)
      XCTAssertEqual(found.spoken, "\(word) · 20.5°")
    }
    // A word no scale can fit goes; the primary does not come back in its place.
    let long = try foot(try device("climate", state: "Riscaldamento in corso"))
    XCTAssertNil(long.text)
    XCTAssertEqual(long.icons, ["minus", "plus"])
  }

  func testAThermalRowWithRoomKeepsItsPrimaryWhateverTheWord() throws {
    // The list widget's row, one column wide: the room decides, so a short and a long word draw the same three buttons.
    for word in ["On", "Riscaldamento in corso"] {
      let found = try foot(try device("climate", state: word), width: 314)
      XCTAssertEqual(found.icons, ["power", "minus", "plus"], word)
      XCTAssertTrue(found.text?.hasPrefix(word) == true, found.text ?? "nil")
      XCTAssertEqual(try foot(try off(word), width: 314).icons, ["power", "minus", "plus"], word)
    }
  }

  func testAThermalRowThatIsOffInTheNarrowCellKeepsTheButtonThatTurnsItOn() throws {
    for word in ["Off", "Spento", "Riscaldamento in corso"] {
      let found = try foot(try off(word))
      XCTAssertEqual(found.icons, ["power"], word)
      // One button leaves the room for the word and the value after it; only a word no scale can fit goes.
      XCTAssertEqual(found.text, word == "Riscaldamento in corso" ? nil : "\(word) · 20.5°")
    }
  }

  func testAThermostatOrWaterHeaterThatOnlyWaitsKeepsItsStepper() throws {
    // As the hub sends it (planning#1639): `idle` and not lit, on, its primary turns it off. A thermostat keeps the tone of its mode.
    for tone in ["heat", "info", "muted"] {
      let waiting = try device("climate", state: "Idle") { tile in
        tile["state"] = "idle"
        tile["tone"] = tone
        tile["lit"] = false
      }
      XCTAssertEqual(try foot(waiting).icons, ["minus", "plus"], tone)
      XCTAssertEqual(try foot(waiting, width: 314).icons, ["power", "minus", "plus"], tone)
    }
  }

  func testOnlyOffIsOffAndWhatIsNotKnownIsNeither() {
    for state in ["heat", "cool", "heating", "idle"] { XCTAssertEqual(LevelRowCell.isOn(state), true, state) }
    XCTAssertEqual(LevelRowCell.isOn("off"), false)
    for state in ["", "unknown", "offline"] { XCTAssertNil(LevelRowCell.isOn(state), state) }
  }

  func testAThermalRowWhoseStateIsUnknownKeepsWhatAnUnknownRowDraws() throws {
    // The hub sends no primary and both directions: neither is the primary, so nothing is taken away for the stepper.
    let unknown = try device("climate", state: "Unknown") { tile in
      tile["state"] = "unknown"
      tile["tone"] = "muted"
      tile["lit"] = false
      tile["primary"] = NSNull()
      tile["pair"] = [("turnOn", "Turn on"), ("turnOff", "Turn off")].map { id, label in
        ["id": id, "label": Self.words(label), "confirm": NSNull(), "needsInput": false, "local": false] as [String: Any]
      }
    }
    XCTAssertEqual(try foot(unknown).icons, ["power", "power-off", "minus", "plus"])
  }

  func testACoverKeepsItsWordAndItsThreeDirectionsAndNoStepper() throws {
    for (word, edit) in [("Open", { (_: inout [String: Any]) in }), ("Closed", { $0["state"] = "closed" }), ("Aperta", { _ in })] {
      let found = try foot(try device("cover", state: word, edit: edit))
      XCTAssertEqual(found.icons, ["arrow-up", "square", "arrow-down"], word)
      XCTAssertEqual(found.text, word)
      // The position has no control here and is still said.
      XCTAssertTrue(found.spoken?.hasPrefix("\(word) · 70") == true, found.spoken ?? "nil")
    }
    // A row with room for all five (the compact Large, two columns wide) draws the stepper too.
    XCTAssertEqual(try foot(try device("cover"), width: 314).icons, ["arrow-up", "square", "arrow-down", "minus", "plus"])
  }

  func testAPlayerKeepsItsStateItsPrimaryAndItsVolume() throws {
    let found = try foot(try device("media"))
    XCTAssertEqual(found.text, "Playing")
    XCTAssertEqual(found.icons, ["pause", "minus", "plus"])
    XCTAssertTrue(found.spoken?.hasPrefix("Playing · 40") == true, found.spoken ?? "nil")
  }

  func testTheStateWordMayShrinkButIsNeverCut() throws {
    for name in ["climate", "media", "light", "plug", "sensor", "cover", "lock"] {
      let found = try foot(try device(name))
      XCTAssertTrue(found.text == nil || found.shrinks, "\(name): a line that cannot shrink ends in an ellipsis when the estimate is short")
    }
  }

  func testEveryOtherFamilyKeepsItsPrimaryAndLosesTheWord() throws {
    // The same long word on a player: it has no temperatures, so the primary stays and the word goes, still spoken.
    let player = try foot(try device("media", state: "In riproduzione"))
    XCTAssertNil(player.text)
    XCTAssertEqual(player.icons, ["pause", "minus", "plus"])
    XCTAssertTrue(player.spoken?.hasPrefix("In riproduzione") == true)
    // A tile the hub sent no temperatures for is not that family either: its primary is drawn.
    let unanswered = try foot(try device("climate", state: "Riscaldamento") { $0["thermal"] = nil })
    XCTAssertNil(unanswered.text)
    XCTAssertEqual(unanswered.icons, ["power", "minus", "plus"])
  }

  func testAnUnknownAlarmKeepsItsFourDirectionsAndNoCrushedWord() throws {
    for word in ["Unknown", "Sconosciuto"] {
      let found = try foot(try device("alarm", state: word))
      XCTAssertEqual(found.icons, ["shield", "house", "moon", "shield-off"], word)
      XCTAssertNil(found.text, "\(word): four buttons leave no room for a word")
      XCTAssertEqual(found.spoken, word)
    }
  }

  func testAnUnknownPlugKeepsItsWordInItalianBesideBothDirections() throws {
    let plug = try device("plug", state: "Sconosciuto") { tile in
      tile["state"] = "unknown"
      tile["primary"] = NSNull()
      tile["pair"] = [("turnOn", "Accendi"), ("turnOff", "Spegni")].map { id, label in
        ["id": id, "label": Self.words(label), "confirm": NSNull(), "needsInput": false, "local": false] as [String: Any]
      }
    }
    let found = try foot(plug)
    XCTAssertEqual(found.text, "Sconosciuto")
    XCTAssertEqual(found.icons, ["power", "power-off"])
  }

  func testEveryControlTheDesignKeepsIsDrawnInARowOfTheLargeWidget() throws {
    for name in ["light", "light-two", "plug", "lock", "cover", "sensor", "media", "alarm", "station"] {
      let subject = try device(name)
      let interpreter = WidgetInterpreter(design: subject.design, data: LevelData.data(subject), locale: Locale(identifier: "en_US"), languages: ["en"])
      let kept = LevelParts.read(subject, cell: .row, interpreter: interpreter).actions.filter(\.meta.keep).count
      XCTAssertGreaterThanOrEqual(try foot(subject).icons.count, kept, "\(name) at 153 pt")
    }
  }

  func testTheOrderIsTheOneWritten() {
    func action(_ primary: Bool, stepper: Bool = false, keep: Bool = true) -> LevelAction {
      var one = LevelAction(meta: WidgetNodeMeta(priority: stepper ? 10 : 0, keep: keep), action: .deviceRun, command: nil, icon: nil, label: nil, primary: primary)
      if stepper { one.companion = [one] }
      return one
    }
    func parts(_ state: String, value: String?, _ actions: [LevelAction]) -> LevelParts {
      LevelParts(
        icon: nil, headline: state, stateText: state, hasValueHeadline: false, segments: [], valueSlot: value, actions: actions, extras: [],
        groups: [])
    }
    let stepper = action(false, stepper: true, keep: false)
    let three = [action(true), stepper]
    // All of it; then the value goes; then the word scales; then the word goes. The controls are the same throughout.
    XCTAssertEqual(LevelRowCell.foot(parts("On", value: "60%", [action(true)]), room: 137, thermal: false, on: true).text, "On · 60%")
    XCTAssertEqual(LevelRowCell.foot(parts("Heating", value: "20.5°", three), room: 139, thermal: false, on: true).text, "Heating")
    let scaled = LevelRowCell.foot(parts("Heating", value: nil, three), room: 137, thermal: false, on: true)
    XCTAssertEqual(scaled.actions.count, 2)
    XCTAssertEqual(scaled.text, "Heating")
    let gone = LevelRowCell.foot(parts("Riscaldamento", value: nil, three), room: 137, thermal: false, on: true)
    XCTAssertEqual(gone.text, "")
    XCTAssertEqual(gone.actions.count, 2, "a control never goes for a word")
    // A thermal tile whose primary and stepper leave no `stateReserve`: on keeps the stepper, off keeps the primary, unknown
    // keeps both. With the reserve free, or with no stepper, nothing is taken away. The word plays no part.
    let needed = 3 * LevelRowCell.buttonWidth + 3 * 4 + LevelRowCell.stateReserve
    for word in ["On", "Riscaldamento in corso"] {
      XCTAssertEqual(LevelRowCell.foot(parts(word, value: nil, three), room: needed - 1, thermal: true, on: true).actions.map(\.primary), [false], word)
      XCTAssertEqual(LevelRowCell.foot(parts(word, value: nil, three), room: needed - 1, thermal: true, on: false).actions.map(\.primary), [true], word)
      XCTAssertEqual(LevelRowCell.foot(parts(word, value: nil, three), room: needed - 1, thermal: true, on: nil).actions.count, 2, word)
      XCTAssertEqual(LevelRowCell.foot(parts(word, value: nil, three), room: needed, thermal: true, on: true).actions.count, 2, word)
    }
    XCTAssertEqual(LevelRowCell.foot(parts("On", value: nil, [action(true)]), room: 137, thermal: true, on: true).actions.map(\.primary), [true])
    // The reserve separates the two rows the widgets draw: the grid's cell and the list's row on the narrowest phone.
    XCTAssertGreaterThan(needed, 153 - 16)
    XCTAssertLessThanOrEqual(needed, 280 - 16)
    // The design's droppable control goes when the kept ones leave it no room at the usual width, and the width stays.
    let cover = LevelRowCell.foot(parts("Open", value: nil, [action(false), action(false), action(true), stepper]), room: 137, thermal: false, on: true)
    XCTAssertEqual(cover.actions.count, 3)
    XCTAssertEqual(cover.width, LevelRowCell.buttonWidth)
    XCTAssertEqual(cover.text, "Open")
    // Only kept controls that do not fit beside each other are drawn narrower, all of them.
    let five = LevelRowCell.foot(parts("Open", value: nil, Array(repeating: action(false), count: 5)), room: 137, thermal: false, on: true)
    XCTAssertEqual(five.actions.count, 5)
    XCTAssertLessThan(five.width, LevelRowCell.buttonWidth)
    XCTAssertLessThanOrEqual(5 * five.width + 5 * 4, 137)
  }
}
