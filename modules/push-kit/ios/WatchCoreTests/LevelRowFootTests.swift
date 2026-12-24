import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The order a row's foot gives way in (planning#1422): the value, then the size of the state word, then (a thermostat, a water
/// heater) the primary, then the state word. A control is never dropped for a word, and nothing is cut with an ellipsis.
final class LevelRowFootTests: XCTestCase {
  private static func words(_ text: String) -> [String: Any] { ["key": "vocab:test.\(text)", "params": [String: Any](), "text": text] }

  private func device(_ name: String, state: String? = nil, edit: @escaping (inout [String: Any]) -> Void = { _ in }) throws -> LevelDevice {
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
    if case .text(let value, _, _, _, _, let shrink)? = line.first { (text, shrinks) = (value, shrink) }
    let icons = items.dropFirst().flatMap(nodes).compactMap { node -> String? in if case .icon(let key, _, _) = node { return key } else { return nil } }
    return Foot(text: text, shrinks: shrinks, spoken: box.accessibility, icons: icons)
  }

  func testTheValueGoesBeforeAnyControl() throws {
    // The thermostat: "Heating · 20.5°" has no room beside three buttons, "Heating" has.
    let found = try foot(try device("climate"))
    XCTAssertEqual(found.text, "Heating")
    XCTAssertEqual(found.icons, ["power", "minus", "plus"], "the stepper stays, as drawn")
    XCTAssertEqual(found.spoken, "Heating · 20.5°")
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

  func testAThermostatWithALongStateWordDropsItsPrimaryAndKeepsTheStepper() throws {
    let found = try foot(try device("climate", state: "Riscaldamento"))
    XCTAssertEqual(found.text, "Riscaldamento")
    XCTAssertEqual(found.icons, ["minus", "plus"])
    XCTAssertEqual(found.spoken, "Riscaldamento · 20.5°")
  }

  func testEveryOtherFamilyKeepsItsPrimaryAndLosesTheWord() throws {
    // The same long word on a player: it has no temperatures, so the primary stays and the word goes, still spoken.
    let player = try foot(try device("media", state: "In riproduzione"))
    XCTAssertNil(player.text)
    XCTAssertEqual(player.icons, ["pause", "minus", "plus"])
    XCTAssertTrue(player.spoken?.hasPrefix("In riproduzione") == true)
    // A thermostat the hub sent no temperatures for is not that family either.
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

  func testNoFixtureLosesAControlInARowOfTheLargeWidget() throws {
    for name in ["light", "light-two", "plug", "lock", "cover", "sensor", "climate", "media", "alarm", "station"] {
      let subject = try device(name)
      let interpreter = WidgetInterpreter(design: subject.design, data: LevelData.data(subject), locale: Locale(identifier: "en_US"), languages: ["en"])
      let wanted = LevelParts.read(subject, cell: .row, interpreter: interpreter).actions.reduce(0) { $0 + 1 + $1.companion.count }
      XCTAssertEqual(try foot(subject).icons.count, wanted, "\(name) at 153 pt")
    }
  }

  func testTheOrderIsTheOneWritten() {
    func action(_ primary: Bool, stepper: Bool = false) -> LevelAction {
      var one = LevelAction(meta: WidgetNodeMeta(priority: 0, keep: true), action: .deviceRun, command: nil, icon: nil, label: nil, primary: primary)
      if stepper { one.companion = [one] }
      return one
    }
    func parts(_ state: String, value: String?, _ actions: [LevelAction]) -> LevelParts {
      LevelParts(
        icon: nil, headline: state, stateText: state, hasValueHeadline: false, segments: [], valueSlot: value, actions: actions, extras: [],
        groups: [])
    }
    let three = [action(true), action(false, stepper: true)]
    // 1: all of it. 2: the value goes. 3: the word scales. 4: thermal drops the primary. 5: the word goes.
    XCTAssertEqual(LevelRowCell.foot(parts("On", value: "60%", [action(true)]), room: 137, thermal: false).text, "On · 60%")
    XCTAssertEqual(LevelRowCell.foot(parts("Heating", value: "20.5°", three), room: 139, thermal: true).text, "Heating")
    let scaled = LevelRowCell.foot(parts("Heating", value: nil, three), room: 137, thermal: true)
    XCTAssertEqual(scaled.actions.count, 2, "scaling comes before the primary goes")
    XCTAssertEqual(scaled.text, "Heating")
    let dropped = LevelRowCell.foot(parts("Riscaldamento", value: nil, three), room: 137, thermal: true)
    XCTAssertEqual(dropped.actions.map(\.primary), [false])
    XCTAssertEqual(LevelRowCell.foot(parts("Riscaldamento", value: nil, three), room: 137, thermal: false).text, "")
    let none = LevelRowCell.foot(parts("Riscaldamento in corso", value: nil, three), room: 137, thermal: true)
    XCTAssertEqual(none.text, "")
    XCTAssertEqual(none.actions.count, 2, "when the word goes anyway, the primary is back")
  }
}
