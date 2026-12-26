import XCTest

@testable import PushKitCore
@testable import WatchCore

/// A fan's oscillation (planning#1407), run on the hub projector's own output (`Tests/Fixtures/levels/fan-oscillation.json`): the
/// tile mirror reaches the design's binds, a box gated by `showIf` is gone when its flag is not true, a stepper reads its value
/// from `valueBind`, a step that would move nothing is drawn with no command, and an entry that uses none of it draws as before.
final class LevelOscillationTests: XCTestCase {
  private static let hub = "hub-a"

  /// The fixture's device. `largeAsMedium` puts the design's Large tree (the axis blocks, with their `showIf` groups) where the
  /// Medium cell reads its tree, so the level cell is what draws it.
  static func fan(
    largeAsMedium: Bool = false, tagGatedGroups: Bool = false, ungated: Bool = false, slot: String? = hub, file: StaticString = #filePath, editTile: (inout [String: Any]) -> Void = { _ in }
  ) throws -> LevelDevice {
    let url = URL(fileURLWithPath: "\(file)").deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("Tests/Fixtures/levels/fan-oscillation.json")
    var root = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
    if var design = root["design"] as? [String: Any], var sizes = design["sizes"] as? [String: Any], largeAsMedium {
      sizes["m"] = tagGatedGroups ? Self.tagged(sizes["l"]) : ungated ? Self.ungated(sizes["l"]) : sizes["l"]
      design["sizes"] = sizes
      root["design"] = design
    }
    if var tile = root["tile"] as? [String: Any] {
      editTile(&tile)
      root["tile"] = tile
    }
    func part(_ key: String) throws -> Data { try JSONSerialization.data(withJSONObject: try XCTUnwrap(root[key])) }
    return LevelDevice(
      design: try JSONDecoder.widget().decode(WidgetDesign.self, from: part("design")),
      tile: try XCTUnwrap(WatchTilesWire.decodeTile(root["tile"])),
      commands: try JSONDecoder().decode([String: WidgetCommand].self, from: part("commands")),
      controls: try JSONDecoder().decode([String: WidgetControl].self, from: part("controls")), slot: slot)
  }

  /// The same tree with a `priority` on every gated box: the wire form that makes the decoder wrap it in a level tag.
  private static func tagged(_ node: Any?) -> Any? {
    if var dict = node as? [String: Any] {
      if dict["showIf"] != nil { dict["priority"] = 5 }
      if let children = dict["children"] as? [Any] { dict["children"] = children.map { tagged($0) ?? $0 } }
      return dict
    }
    return node
  }

  /// The same tree with every `showIf` removed: a column with controls and no gated box in it.
  private static func ungated(_ node: Any?) -> Any? {
    guard var dict = node as? [String: Any] else { return node }
    dict.removeValue(forKey: "showIf")
    if let children = dict["children"] as? [Any] { dict["children"] = children.map { ungated($0) ?? $0 } }
    return dict
  }

  private func draw(_ device: LevelDevice, _ cell: LevelCell = .mediumFull) -> WidgetDraw {
    LevelInterpreter.draw(device, cell: cell, width: 364, height: nil, locale: Locale(identifier: "en_US"), languages: ["en"])
  }

  private func nodes(_ draw: WidgetDraw) -> [WidgetDraw] {
    switch draw {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [draw] + children.flatMap(nodes)
    case .button(_, _, let face): return [draw] + nodes(face)
    case .slot(_, let inner): return [draw] + nodes(inner)
    default: return [draw]
    }
  }

  private func texts(_ draw: WidgetDraw) -> [String] {
    nodes(draw).compactMap { if case .text(let text, _, _, _, _, _, _) = $0 { return text } else { return nil } }
  }

  private func controls(_ draw: WidgetDraw) -> [DrawControl] {
    nodes(draw).flatMap { node -> [DrawControl] in if case .controls(let drawn, _, _, _) = node { return drawn } else { return [] } }
  }

  private func steppers(_ draw: WidgetDraw) -> [(minus: DrawControlButton, value: String, plus: DrawControlButton)] {
    controls(draw).compactMap { if case .stepper(let minus, let value, let plus) = $0 { return (minus, value, plus) } else { return nil } }
  }

  // MARK: The tile mirror

  func testTheTileCarriesTheOscillationAndItsRecordIsWhatTheBindsRead() throws {
    let device = try Self.fan()
    let horizontal = try XCTUnwrap(device.tile.oscillation?.horizontal)
    XCTAssertEqual(device.tile.oscillation?.on, true)
    XCTAssertEqual(horizontal.span, "90")
    XCTAssertNil(horizontal.angle)
    XCTAssertEqual(horizontal.can["fromMinus"], true)
    let record = LevelData.tileRecord(device)
    XCTAssertEqual(record["oscillation.horizontal.on"], .flag(true))
    XCTAssertEqual(record["oscillation.horizontal.sweeping"], .flag(true))
    XCTAssertEqual(record["oscillation.horizontal.from"], .text("-45°"))
    XCTAssertEqual(record["oscillation.vertical.angle"], .text("0°"))
    XCTAssertEqual(record["oscillation.vertical.can.angleMinus"], .flag(true))
    XCTAssertNil(record["oscillation.horizontal.angle"], "a word the hub sent as null is no field: the control draws the dash")
    XCTAssertNil(record["oscillation.vertical.span"])
  }

  func testAFanWithASingleFlagCarriesOnlyThatAndATileWithNoMirrorCarriesNone() throws {
    let single = try Self.fan { $0["oscillation"] = ["on": true] }
    XCTAssertEqual(single.tile.oscillation, WatchTileOscillation(on: true, horizontal: nil, vertical: nil))
    let record = LevelData.tileRecord(single)
    XCTAssertEqual(record["oscillation.on"], .flag(true))
    XCTAssertNil(record["oscillation.horizontal.on"])
    for garbage: Any in ["x", 3, [Any]()] {
      XCTAssertNil(try Self.fan { $0["oscillation"] = garbage }.tile.oscillation)
    }
    XCTAssertNil(try Self.fan { $0.removeValue(forKey: "oscillation") }.tile.oscillation)
  }

  // MARK: showIf on a level

  func testAGroupWhoseFlagIsNotTrueIsGoneWithEverythingInIt() throws {
    let shown = texts(draw(try Self.fan(largeAsMedium: true)))
    // Horizontal sweeps (From, To), vertical is fixed (Angle): one of each group, the other two are hidden.
    XCTAssertEqual(shown.filter { $0 == "From" }.count, 1)
    XCTAssertEqual(shown.filter { $0 == "To" }.count, 1)
    XCTAssertEqual(shown.filter { $0 == "Angle" }.count, 1)
    XCTAssertEqual(steppers(draw(try Self.fan(largeAsMedium: true))).map { $0.value }, ["-45°", "+45°", "0°"])
  }

  func testAGatedGroupCarryingALevelTagIsHiddenAsWell() throws {
    let shown = texts(draw(try Self.fan(largeAsMedium: true, tagGatedGroups: true)))
    XCTAssertEqual(shown.filter { $0 == "From" }.count, 1)
    XCTAssertEqual(shown.filter { $0 == "Angle" }.count, 1)
    let none = try Self.fan(largeAsMedium: true, tagGatedGroups: true) { $0.removeValue(forKey: "oscillation") }
    XCTAssertEqual(texts(draw(none)).filter { ["From", "To", "Angle"].contains($0) }, [])
  }

  func testAColumnWithControlsAndNoGatedBoxIsNotAnExtraAsBefore() throws {
    let shown = texts(draw(try Self.fan(largeAsMedium: true, ungated: true)))
    XCTAssertEqual(shown.filter { ["From", "To", "Angle"].contains($0) }, [], "only a column holding a gated box joins the extras")
    XCTAssertEqual(texts(draw(try Self.fan(largeAsMedium: true))).filter { $0 == "From" }.count, 1)
  }

  /// A tree that uses none of the new fields: tagged and untagged nodes are shown and resolve alike, and a tagged node with no
  /// `showIf` is shown whatever the data.
  func testATreeWithoutShowIfDrawsTaggedAndUntaggedNodesAlike() throws {
    let device = try Self.fan()
    let interpreter = WidgetInterpreter(design: device.design, data: LevelData.data(device), locale: Locale(identifier: "en_US"), languages: ["en"])
    let plain = WidgetNode.stack(axis: .column, space: .none, align: .start, box: WidgetBox(), children: [.text(text: "a", bind: nil, style: WidgetTextStyle())])
    let tagged = WidgetNode.tagged(WidgetNodeMeta(priority: 1, keep: false, slot: nil), plain)
    XCTAssertTrue(interpreter.shown(plain, item: nil))
    XCTAssertTrue(interpreter.shown(tagged, item: nil))
    XCTAssertEqual(interpreter.resolve(tagged, item: nil), interpreter.resolve(plain, item: nil))
    XCTAssertEqual(try XCTUnwrap(tagged.visible(interpreter)).walk.count, tagged.walk.count)
  }

  func testAFlagThatReadsNothingHidesTheBoxAsFalseDoes() throws {
    // The vertical axis is not on the tile at all: neither of its groups has a flag to read, so neither is drawn.
    let device = try Self.fan(largeAsMedium: true) { $0["oscillation"] = ["on": true, "horizontal": ($0["oscillation"] as? [String: Any])?["horizontal"] ?? [:]] }
    let shown = texts(draw(device))
    XCTAssertEqual(shown.filter { $0 == "From" }.count, 1)
    XCTAssertEqual(shown.filter { $0 == "Angle" }.count, 0)
    let none = try Self.fan(largeAsMedium: true) { $0.removeValue(forKey: "oscillation") }
    XCTAssertEqual(texts(draw(none)).filter { ["From", "To", "Angle"].contains($0) }, [], "no mirror: no group")
  }

  func testTheOtherAxisShowsItsOwnGroupWhenItsFlagsFlip() throws {
    let device = try Self.fan(largeAsMedium: true) { tile in
      var osc = tile["oscillation"] as? [String: Any] ?? [:]
      for axis in ["horizontal", "vertical"] {
        var value = osc[axis] as? [String: Any] ?? [:]
        value["sweeping"] = !(value["sweeping"] as? Bool ?? false)
        value["fixed"] = !(value["fixed"] as? Bool ?? false)
        osc[axis] = value
      }
      tile["oscillation"] = osc
    }
    let shown = texts(draw(device))
    XCTAssertEqual(shown.filter { $0 == "From" }.count, 1)
    XCTAssertEqual(shown.filter { $0 == "Angle" }.count, 1)
    XCTAssertEqual(shown.filter { $0 == "To" }.count, 1, "one sweep group and one fixed group, whichever axis carries them")
    XCTAssertEqual(steppers(draw(device)).count, 3)
  }

  /// `visible` is the one rule for every container: a row, a column and a grid gated by a flag that is false or missing are dropped,
  /// a true one stays, and what is inside a dropped box goes with it.
  func testRowColumnAndGridAreHiddenByTheSameRuleAsTheGenericTree() throws {
    let device = try Self.fan()
    let interpreter = WidgetInterpreter(design: device.design, data: LevelData.data(device), locale: Locale(identifier: "en_US"), languages: ["en"])
    func gated(_ flag: String?) -> WidgetBox {
      var box = WidgetBox()
      box.showIf = flag
      return box
    }
    func leaf(_ word: String) -> WidgetNode { .text(text: word, bind: nil, style: WidgetTextStyle()) }
    let on = "tile.oscillation.horizontal.on"
    let off = "tile.oscillation.vertical.on"
    let tree = WidgetNode.stack(
      axis: .column, space: .none, align: .start, box: WidgetBox(),
      children: [
        .stack(axis: .row, space: .none, align: .start, box: gated(on), children: [leaf("row-true")]),
        .stack(axis: .row, space: .none, align: .start, box: gated(off), children: [leaf("row-false")]),
        .stack(axis: .column, space: .none, align: .start, box: gated("tile.oscillation.nothing"), children: [leaf("column-missing")]),
        .grid(cols: 2, space: .none, box: gated(off), children: [leaf("grid-false")]),
        .grid(cols: 2, space: .none, box: gated(on), children: [leaf("grid-true")]),
        .tagged(
          WidgetNodeMeta(priority: 1, keep: false, slot: nil),
          .stack(axis: .column, space: .none, align: .start, box: gated(off), children: [leaf("tagged-false")])),
        .stack(axis: .row, space: .none, align: .start, box: gated(off), children: [.stack(axis: .row, space: .none, align: .start, box: gated(on), children: [leaf("inside-false")])]),
        leaf("plain"),
      ])
    let kept = try XCTUnwrap(tree.visible(interpreter))
    let words = kept.walk.compactMap { node -> String? in if case .text(let text?, _, _) = node { return text } else { return nil } }
    XCTAssertEqual(words, ["row-true", "grid-true", "plain"])
    // A hidden root is no tree.
    XCTAssertNil(WidgetNode.stack(axis: .column, space: .none, align: .start, box: gated(off), children: []).visible(interpreter))
  }

  // MARK: valueBind, enabledBind, the selections

  func testAStepperReadsItsValueFromItsBindAndAnUnreadBindIsTheDash() throws {
    let found = steppers(draw(try Self.fan(largeAsMedium: true)))
    XCTAssertEqual(found.map { $0.value }, ["-45°", "+45°", "0°"])
    let unread = try Self.fan(largeAsMedium: true) { tile in
      var osc = tile["oscillation"] as? [String: Any] ?? [:]
      var horizontal = osc["horizontal"] as? [String: Any] ?? [:]
      horizontal["from"] = NSNull()
      horizontal.removeValue(forKey: "to")
      osc["horizontal"] = horizontal
      tile["oscillation"] = osc
    }
    XCTAssertEqual(steppers(draw(unread)).map { $0.value }, ["—", "—", "0°"], "null or missing is the dash, never the literal the hub wrote")
  }

  func testAStepThatWouldMoveNothingHasNoCommandAndTheOthersCarryTheHubsOwn() throws {
    let found = steppers(draw(try Self.fan(largeAsMedium: true)))
    // From and To (horizontal) can step both ways; the vertical angle can too.
    for stepper in found {
      XCTAssertNotNil(stepper.minus.command)
      XCTAssertNotNil(stepper.plus.command)
    }
    XCTAssertEqual(found[0].minus.command?.action, "control:fan.oscillation.horizontal.from")
    XCTAssertEqual(found[0].minus.command?.operand, .step(-1))
    XCTAssertEqual(found[0].plus.command?.operand, .step(1))
    XCTAssertEqual(found[0].plus.command?.slot, Self.hub, "stamped with the hub the tile came from")
    let blocked = try Self.fan(largeAsMedium: true) { tile in
      var osc = tile["oscillation"] as? [String: Any] ?? [:]
      var horizontal = osc["horizontal"] as? [String: Any] ?? [:]
      horizontal["can"] = ["fromMinus": false, "fromPlus": true, "toMinus": true]
      osc["horizontal"] = horizontal
      tile["oscillation"] = osc
    }
    let after = steppers(draw(blocked))
    XCTAssertNil(after[0].minus.command, "enabledBind false: dimmed, nothing to run")
    XCTAssertNotNil(after[0].plus.command)
    XCTAssertNotNil(after[1].minus.command)
    XCTAssertNil(after[1].plus.command, "enabledBind that reads nothing is not enabled")
  }

  func testChipsAndButtonsReadTheirSelectionThroughSelectedBind() throws {
    let drawn = controls(draw(try Self.fan(largeAsMedium: true)))
    var spans: [DrawControlButton] = []
    var switches: [DrawControlButton] = []
    for control in drawn {
      if case .chips(let chips) = control { spans = chips }
      if case .buttons(let buttons) = control, buttons.count == 1 { switches += buttons }
    }
    XCTAssertEqual(spans.map { $0.id }, ["60", "90", "120"])
    XCTAssertEqual(spans.map { $0.selected }, [false, true, false])
    XCTAssertEqual(switches.map { $0.id }, ["fan.oscillation.horizontal", "fan.oscillation.vertical"])
    XCTAssertEqual(switches.map { $0.selected }, [true, false])
    XCTAssertEqual(spans[1].command?.operand, .text("90"))
  }

  func testTheMediumCellDrawsTheOscillationSwitchesAsASecondExtra() throws {
    let device = try Self.fan()
    let found = controls(draw(device)).compactMap { control -> [DrawControlButton]? in
      if case .buttons(let buttons) = control, buttons.count == 2 { return buttons } else { return nil }
    }
    XCTAssertEqual(found.count, 1)
    XCTAssertEqual(found[0].map { $0.icon }, ["move-horizontal", "move-vertical"])
    XCTAssertEqual(found[0].map { $0.selected }, [true, false])
    XCTAssertEqual(found[0][1].command?.action, "control:fan.oscillation.vertical")
    XCTAssertEqual(found[0][1].command?.operand, .text("toggle"))
  }

  // MARK: What does not use any of it

  func testAControlWithNoNewFieldDrawsExactlyAsBefore() throws {
    let plain = WidgetControlButton(id: "a", icon: "power", label: nil, command: WidgetCommand(ref: .device(7), action: "turnOn"))
    XCTAssertNil(plain.enabledBind)
    let stepper = WidgetControl.stepper(minus: plain, value: "21.5", plus: plain)
    var data = WidgetData()
    data.records["controls"] = ["x": .controls([stepper, .chips([plain], selected: "a"), .buttons([plain])])]
    let device = try Self.fan()
    let interpreter = WidgetInterpreter(design: device.design, data: data, locale: Locale(identifier: "en_US"), languages: ["en"])
    let drawn = interpreter.resolve(.controls(bind: "controls.x", size: .m), item: nil)
    guard case .controls(let all, _, _, _) = drawn, case .stepper(let minus, let value, let plus) = all[0] else { return XCTFail("no stepper") }
    XCTAssertEqual(value, "21.5", "no valueBind: the literal the hub wrote")
    XCTAssertNotNil(minus.command)
    XCTAssertNotNil(plus.command)
    XCTAssertEqual(all.count, 3)
    // The wire without the new keys decodes to the same control.
    let json = Data(#"{"kind":"stepper","minus":{"id":"a"},"value":"1","plus":{"id":"b"}}"#.utf8)
    XCTAssertEqual(try JSONDecoder().decode(WidgetControl.self, from: json), .stepper(minus: WidgetControlButton(id: "a", icon: nil, label: nil, command: nil), value: "1", plus: WidgetControlButton(id: "b", icon: nil, label: nil, command: nil)))
  }

  func testABoundStepperIgnoresItsLiteralAndAnUnreadBindIsTheDash() throws {
    let button = WidgetControlButton(id: "a", icon: nil, label: nil, command: nil)
    var data = WidgetData()
    data.records["tile"] = ["angle": .text("12°")]
    data.records["controls"] = [
      "bound": .controls([.stepper(minus: button, value: "99", plus: button, valueBind: "tile.angle")]),
      "unread": .controls([.stepper(minus: button, value: "99", plus: button, valueBind: "tile.nothing")]),
    ]
    let interpreter = WidgetInterpreter(design: try Self.fan().design, data: data, locale: Locale(identifier: "en_US"), languages: ["en"])
    func value(_ key: String) -> String? {
      guard case .controls(let all, _, _, _) = interpreter.resolve(.controls(bind: "controls.\(key)", size: .m), item: nil),
        case .stepper(_, let value, _)? = all.first
      else { return nil }
      return value
    }
    XCTAssertEqual(value("bound"), "12°")
    XCTAssertEqual(value("unread"), "—", "an unread bind is the dash, never the literal")
  }

  func testTheNewFieldsRoundTripThroughTheWire() throws {
    let json = Data(#"{"kind":"stepper","minus":{"id":"a","enabledBind":"tile.x"},"value":"—","valueBind":"tile.y","plus":{"id":"b"}}"#.utf8)
    let decoded = try JSONDecoder().decode(WidgetControl.self, from: json)
    guard case .stepper(let minus, _, _, let valueBind) = decoded else { return XCTFail("not a stepper") }
    XCTAssertEqual(minus.enabledBind, "tile.x")
    XCTAssertEqual(valueBind, "tile.y")
    XCTAssertEqual(try JSONDecoder().decode(WidgetControl.self, from: JSONEncoder().encode(decoded)), decoded)
    XCTAssertEqual(decoded.stamped(slot: "s"), decoded.stamped(slot: "s"))
    guard case .stepper(let kept, _, _, let keptBind) = decoded.stamped(slot: "s").choosing(3) else { return XCTFail("not a stepper") }
    XCTAssertEqual(kept.enabledBind, "tile.x", "stamping and choosing keep the bind")
    XCTAssertEqual(keptBind, "tile.y")
  }
}
