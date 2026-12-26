import XCTest

@testable import PushKitCore
@testable import WatchCore

/// A command that needs a question never runs from a widget, unlocked phone or not (planning#1422): it opens the device's page.
/// The effect of a tap is `WidgetDeepLink.effectiveAction`, as the widget host decides it.
final class WidgetAskTests: XCTestCase {
  private static let slot = "hub-a"

  private func wire(
    kind: String = "cover", role: String, guarded: Bool, primary: String? = "close", confirm: String? = nil, state: String = "open",
    secondary: String = #"{"type":"position","value":40,"canStop":true}"#
  ) throws -> WatchTile {
    let asks = confirm.map { "\"\($0)\"" } ?? "null"
    let action = primary.map {
      #"{"id":"\#($0)","label":{"text":"Go"},"confirm":\#(asks),"needsInput":false,"local":false}"#
    } ?? "null"
    let json = """
      {"ref":{"kind":"device","deviceId":5},"authority":5,"kind":"\(kind)","role":"\(role)","name":"Side","stateText":{"text":"Open"},
       "state":"\(state)","tone":"muted","guarded":\(guarded),"primary":\(action),"primaryGated":false,"secondary":[\(secondary)]}
      """
    return try XCTUnwrap(WatchTilesWire.decodeTile(try JSONSerialization.jsonObject(with: Data(json.utf8))))
  }

  private func effect(_ command: WidgetCommand?) -> WidgetAction { WidgetDeepLink.effectiveAction(.deviceRun, command) }

  private func strip(_ tile: WatchTile) throws -> [WidgetControlButton] {
    guard case .buttons(let buttons)? = WidgetTileControls.controls(tile, languages: ["en"]).first else { throw XCTSkip("no strip") }
    return buttons
  }

  private func chips(_ tile: WatchTile) throws -> [WidgetControlButton] {
    guard case .chips(let chips, _, _)? = WidgetTileControls.controls(tile, languages: ["en"]).first else { throw XCTSkip("no chips") }
    return chips
  }

  private func assertAsks(_ tile: WatchTile, _ name: String, line: UInt = #line) throws {
    let buttons = try strip(tile)
    XCTAssertEqual(buttons.map { effect($0.command) }, [.deviceOpen, .deviceRun, .deviceOpen], name, line: line)
    XCTAssertEqual(buttons.map { $0.command?.confirm }, ["garage-open", nil, "garage-close"], name, line: line)
    let url = try buttons[0].command.flatMap { WidgetDeepLink.url(for: $0, scheme: "app") }
    XCTAssertEqual(url?.absoluteString, "app://device/5?confirm=garage-open", name, line: line)
    let primary = try XCTUnwrap(WidgetTileControls.primary(tile))
    XCTAssertEqual(effect(primary), .deviceOpen, name, line: line)
    for command in buttons.compactMap(\.command) + [primary] {
      XCTAssertTrue(WidgetTileControls.offers(tile: tile, command: command), "\(name) \(command.action)", line: line)
    }
  }

  // MARK: the controls the phone builds from a tile

  func testAGarageOrAGateOpensItsPageForOpenCloseAndThePrimaryAndStopsAtOnce() throws {
    try assertAsks(try wire(role: "garage", guarded: true, confirm: "garage-close"), "garage")
    try assertAsks(try wire(role: "gate", guarded: true, primary: "open", confirm: "garage-open", state: "closed"), "gate")
    // A hub that names no question on the primary: the guard alone says it is a way in.
    try assertAsks(try wire(role: "gate", guarded: true), "gate, no word")
    // And the reverse: the primary asks on a tile that is not marked guarded.
    try assertAsks(try wire(role: "gate", guarded: false, confirm: "garage-close"), "gate, no guard")
  }

  func testAMovingGarageStopsAtOneTapFromItsPrimaryToo() throws {
    let moving = try wire(role: "garage", guarded: true, primary: "stop", state: "moving")
    let primary = try XCTUnwrap(WidgetTileControls.primary(moving))
    XCTAssertEqual(effect(primary), .deviceRun)
    XCTAssertTrue(WidgetTileControls.offers(tile: moving, command: primary))
  }

  func testAnOrdinaryCoverStillMovesAtOneTap() throws {
    for role in ["shutter", "blind", "awning", "curtain", "window"] {
      let cover = try wire(role: role, guarded: false)
      XCTAssertEqual(try strip(cover).map { effect($0.command) }, [.deviceRun, .deviceRun, .deviceRun], role)
      XCTAssertEqual(effect(WidgetTileControls.primary(cover)), .deviceRun, role)
    }
  }

  func testAPrimaryThatAsksOpensThePageWhateverItsWordAndALockStillLocks() throws {
    let unlock = try wire(kind: "lock", role: "lock", guarded: true, primary: "unlock", confirm: "unlock", secondary: "")
    XCTAssertEqual(effect(WidgetTileControls.primary(unlock)), .deviceOpen)
    let unknown = try wire(kind: "switch", role: "switch", guarded: false, primary: "turnOn", confirm: "a-word-of-tomorrow", secondary: "")
    let command = try XCTUnwrap(WidgetTileControls.primary(unknown))
    XCTAssertEqual(effect(command), .deviceOpen)
    XCTAssertNil(WidgetDeepLink.url(for: command, scheme: "app")?.query, "a word this build does not know opens the page plain")
    let lock = try wire(kind: "lock", role: "lock", guarded: true, primary: "lock", secondary: "")
    XCTAssertEqual(effect(WidgetTileControls.primary(lock)), .deviceRun)
  }

  /// An entry drawn by an earlier build, or before the tile began to ask, carries no question: at tap time it is out of date.
  func testACommandDrawnWithoutItsQuestionIsNotOffered() throws {
    let garage = try wire(role: "garage", guarded: true, confirm: "garage-close")
    for (action, operand) in [("setPosition", WidgetOperand.number(100)), ("setPosition", .number(40)), ("setPosition", .step(1)), ("close", .none), ("open", .none)] {
      let old = WidgetCommand(ref: .device(5), action: action, operand: operand, guarded: true)
      XCTAssertFalse(WidgetTileControls.offers(tile: garage, command: old), "\(action) \(operand)")
    }
    XCTAssertTrue(WidgetTileControls.offers(tile: garage, command: WidgetCommand(ref: .device(5), action: "stop", guarded: true)))
  }

  func testOnlyTheDisarmedChipOfAnAlarmOpensThePage() throws {
    let modes = #"{"type":"modes","current":"away","options":[{"value":"disarmed","label":{"text":"Disarmed"}},{"value":"home","label":{"text":"Home"}},{"value":"away","label":{"text":"Away"}}]}"#
    let alarm = try wire(kind: "alarm", role: "alarm", guarded: true, primary: "disarm", confirm: "disarm", state: "armed_away", secondary: modes)
    let found = try chips(alarm)
    XCTAssertEqual(found.map { effect($0.command) }, [.deviceOpen, .deviceRun, .deviceRun])
    XCTAssertEqual(found.map { $0.command?.confirm }, ["disarm", nil, nil])
    XCTAssertTrue(found.compactMap(\.command).allSatisfy { $0.guarded && WidgetTileControls.offers(tile: alarm, command: $0) })
    // The same word on another device is no disarm.
    let other = try wire(kind: "climate", role: "thermostat", guarded: false, primary: nil, secondary: modes)
    XCTAssertEqual(try chips(other).map { effect($0.command) }, [.deviceRun, .deviceRun, .deviceRun])
  }

  // MARK: a motorised door

  /// A hub before its train 26 sends a door unguarded and with no question; a later one marks it as it marks a garage.
  func testAMotorisedDoorAsksLikeAGarageWhetherOrNotTheHubMarksIt() throws {
    try assertAsks(try wire(role: "door", guarded: false), "door, not marked")
    try assertAsks(try wire(role: "door", guarded: true, confirm: "garage-close"), "door, marked")
    let old = WidgetCommand(ref: .device(5), action: "setPosition", operand: .number(100))
    XCTAssertFalse(WidgetTileControls.offers(tile: try wire(role: "door", guarded: false), command: old))
    // The word is a cover's role: a contact sensor on a door is no motor.
    let contact = try wire(kind: "sensor-binary", role: "door", guarded: false, primary: "turnOn", secondary: "")
    XCTAssertEqual(effect(WidgetTileControls.primary(contact)), .deviceRun)
  }

  func testADesignOfADoorAsksWhetherOrNotTheHubMarksIt() throws {
    let found = drawn(try cover("door", guarded: false))
    XCTAssertEqual(found.map(\.action), [.deviceOpen, .deviceRun, .deviceOpen])
    XCTAssertEqual(drawn(try cover("door", guarded: false), .tap).map(\.action), [.deviceOpen])
  }

  func testATapOnAWholeWidgetNeverMovesADoorAndStillStopsIt() throws {
    let design = WidgetDesign(
      id: "d", name: "D", families: [.small], sources: [WidgetSource(deviceId: 5)], sizes: [.small: .spacer], tap: .primaryAction)
    XCTAssertEqual(WidgetTapPlan.resolve(design: design, tile: try wire(role: "door", guarded: false, primary: "open")), .open)
    XCTAssertEqual(WidgetTapPlan.resolve(design: design, tile: try wire(role: "door", guarded: false, primary: "stop")), .run(deviceId: 5))
    XCTAssertEqual(WidgetTapPlan.resolve(design: design, tile: try wire(role: "blind", guarded: false, primary: "open")), .run(deviceId: 5))
  }

  /// During the entry delay the hub's `arming` offers `cancel`, with no question, and what it runs is a disarm.
  func testCancellingAnArmingAlarmIsADisarmAndAsks() throws {
    let arming = try wire(kind: "alarm", role: "alarm", guarded: true, primary: "cancel", state: "arming", secondary: "")
    let row = try XCTUnwrap(WidgetTileControls.primary(arming))
    XCTAssertEqual(effect(row), .deviceOpen)
    XCTAssertEqual(row.confirm, "disarm")
    XCTAssertFalse(WidgetTileControls.offers(tile: arming, command: WidgetCommand(ref: .device(5), action: "cancel", guarded: true)))
    let level = try XCTUnwrap(LevelData.primaryCommand(arming, slot: Self.slot))
    XCTAssertEqual(level.action, .deviceOpen)
    XCTAssertEqual(level.command.confirm, "disarm")
    // A script's cancel is no disarm.
    let script = try wire(kind: "action", role: "script", guarded: false, primary: "cancel", secondary: "")
    XCTAssertEqual(effect(WidgetTileControls.primary(script)), .deviceRun)
  }

  // MARK: a small widget

  /// A small widget takes one address for all its links: with none of its own, a button that opens the page would open the app.
  func testASmallWidgetOpensThePageOfItsDevice() throws {
    let gate = try cover("gate", guarded: true)
    XCTAssertEqual(LevelWidgetPage.url(size: .small, devices: [gate], scheme: "app")?.absoluteString, "app://device/104")
    XCTAssertNil(LevelWidgetPage.url(size: .medium, devices: [gate], scheme: "app"), "a larger one has a link per button")
    XCTAssertNil(LevelWidgetPage.url(size: .small, devices: [], scheme: "app"))
    let standIn = try LevelInterpreterTests.device("cover", slot: Self.slot) { $0["choiceFrom"] = 300 }
    XCTAssertEqual(
      LevelWidgetPage.url(size: .small, devices: [standIn], scheme: "app")?.absoluteString, "app://device/300", "the container's page")
    // What acts at once keeps acting: the address is for the links alone.
    XCTAssertEqual(drawn(gate, .small).filter { $0.command?.action == "control:cover.stop" }.map(\.action), [.deviceRun])
  }

  // MARK: the designs the hub draws

  private func cover(_ role: String, guarded: Bool, primary: String = "close", confirm: String? = nil, commands: [String: WidgetCommand]? = nil) throws -> LevelDevice {
    let device = try LevelInterpreterTests.device("cover", slot: Self.slot) { tile in
      tile["role"] = role
      tile["guarded"] = guarded
      tile["lit"] = true
      tile["primary"] = [
        "id": primary, "label": ["text": "Go"], "confirm": confirm ?? NSNull(), "needsInput": false, "local": false,
      ] as [String: Any]
    }
    return LevelDevice(
      design: device.design, tile: device.tile, values: device.values, commands: commands ?? device.commands, controls: device.controls,
      slot: Self.slot)
  }

  private func buttons(_ draw: WidgetDraw) -> [(action: WidgetAction, command: WidgetCommand?, lit: Bool)] {
    func lit(_ face: WidgetDraw) -> Bool {
      if case .stack(_, _, _, let box, _) = face { return box.fill == .toneFill(.primary) }
      return false
    }
    switch draw {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.flatMap(buttons)
    case .slot(_, let inner): return buttons(inner)
    case .button(let action, let command, let face): return [(WidgetDeepLink.effectiveAction(action, command), command, lit(face))]
    default: return []
    }
  }

  private func drawn(_ device: LevelDevice, _ cell: LevelCell = .row, width: Double = 153, height: Double? = nil) -> [(action: WidgetAction, command: WidgetCommand?, lit: Bool)] {
    buttons(LevelInterpreter.draw(device, cell: cell, width: width, height: height, locale: Locale(identifier: "en_US"), languages: ["en"]))
  }

  func testADesignOfAnOlderHubAsksForAGarageOrAGateToo() throws {
    let found = drawn(try cover("gate", guarded: true))
    XCTAssertEqual(found.map(\.action), [.deviceOpen, .deviceRun, .deviceOpen])
    XCTAssertEqual(found.map { $0.command?.confirm }, ["garage-open", nil, "garage-close"])
    XCTAssertEqual(drawn(try cover("gate", guarded: true), .tap).map(\.action), [.deviceOpen], "the whole cell is the primary")
    XCTAssertEqual(drawn(try cover("blind", guarded: false)).map(\.action), [.deviceRun, .deviceRun, .deviceRun])
    XCTAssertEqual(drawn(try cover("blind", guarded: false), .tap).map(\.action), [.deviceRun])
  }

  func testTheSliderOfACoverThatAsksOpensThePageAndSaysNoDirection() throws {
    let gate = try cover("gate", guarded: true)
    guard case .controls(let list)? = LevelData.data(gate).records["controls"]?["extra.position"],
      case .slider(_, _, _, _, _, _, let command)? = list.first
    else { return XCTFail("no slider") }
    XCTAssertEqual(effect(command), .deviceOpen)
    XCTAssertNil(WidgetDeepLink.url(for: command, scheme: "app")?.query)
  }

  /// The hub names the page (`device.open`) for Open and Close: which of the two is the primary is told by the button's own name.
  func testTheFilledButtonOfACoverThatAsksIsItsPrimary() throws {
    let ref = WidgetCommandRef.device(104)
    let asked = [
      "primary.cover.open": WidgetCommand(ref: ref, action: "device.open", confirm: "garage-open"),
      "primary.cover.stop": WidgetCommand(ref: ref, action: "control:cover.stop", guarded: true),
      "primary.cover.close": WidgetCommand(ref: ref, action: "device.open", confirm: "garage-close"),
    ]
    let open = try cover("garage", guarded: true, primary: "close", confirm: "garage-close", commands: asked)
    XCTAssertEqual(drawn(open).map(\.lit), [false, false, true], "an open one fills Close")
    let closed = try cover("garage", guarded: true, primary: "open", confirm: "garage-open", commands: asked)
    XCTAssertEqual(drawn(closed).map(\.lit), [true, false, false], "a closed one fills Open alone")
    let moving = try cover("garage", guarded: true, primary: "stop", commands: asked)
    XCTAssertEqual(drawn(moving).map(\.lit), [false, true, false])
  }

  /// The hub sends the chips of a design with no guard of their own: the tile's is theirs, or the tap is refused as out of date.
  func testTheDisarmedChipOfADesignOpensThePageAndTheArmingOnesRun() throws {
    let device = try LevelInterpreterTests.device("alarm", slot: Self.slot) { tile in
      let options = ["disarmed", "away"].map { ["value": $0, "label": ["text": $0]] as [String: Any] }
      tile["secondary"] = [["type": "modes", "current": "disarmed", "options": options] as [String: Any]]
    }
    func chip(_ value: String) -> WidgetControlButton {
      WidgetControlButton(id: value, icon: nil, label: value, command: WidgetCommand(ref: .device(109), action: "setMode", operand: .text(value)))
    }
    let alarm = LevelDevice(
      design: device.design, tile: device.tile, controls: ["extra.modes": .chips([chip("disarmed"), chip("away")], selected: nil)], slot: Self.slot)
    guard case .controls(let list)? = LevelData.data(alarm).records["controls"]?["extra.modes"], case .chips(let found, _, _)? = list.first
    else { return XCTFail("no chips") }
    XCTAssertEqual(found.map { effect($0.command) }, [.deviceOpen, .deviceRun])
    for command in found.compactMap(\.command) {
      XCTAssertTrue(command.guarded)
      XCTAssertTrue(WidgetTileControls.offers(tile: alarm.tile, command: command), "\(command.operand)")
    }
  }
}
