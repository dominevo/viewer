import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The controls a device row draws and the commands they carry (planning#1399, phase 2): derived on the phone from the
/// tile's `secondary[]` and `primary`, as the watch does. The hub re-checks every run.
final class WidgetTileControlsTests: XCTestCase {
  private func tile(
    _ kind: String = "light", id: Int = 5, primary: String? = "turnOff", confirm: WatchTileConfirm? = nil, guarded: Bool = false,
    gated: Bool = false, secondary: [WatchTileSecondary] = [], state: String = ""
  ) -> WatchTile {
    WatchTile(
      ref: .device(id), authority: id, kind: kind, name: "Kitchen", stateText: "On", value: nil, tone: .muted, guarded: guarded,
      primary: primary.map { WatchTileAction(id: $0, label: "Go", confirm: confirm, needsInput: false, local: false) },
      primaryGated: gated, secondary: secondary, state: state)
  }

  func testASwitchMarksTheSegmentOfItsState() {
    func selected(_ plug: WatchTile) -> [Bool]? {
      guard case .buttons(let buttons)? = WidgetTileControls.controls(plug, languages: ["en"]).first else { return nil }
      return buttons.map(\.selected)
    }
    XCTAssertEqual(selected(tile("switch", primary: "turnOff", state: "on")), [false, true])
    XCTAssertEqual(selected(tile("switch", primary: "turnOn", state: "off")), [true, false])
    // A hub that sent no state word: the action the switch does not offer says where it is.
    XCTAssertEqual(selected(tile("switch", primary: "turnOff")), [false, true])
    XCTAssertEqual(selected(tile("switch", primary: "turnOn")), [true, false])
    // Neither state is claimed while the device is unreachable.
    XCTAssertEqual(selected(tile("switch", primary: "turnOff", state: "offline")), [false, false])
  }

  private func command(_ action: String, _ operand: WidgetOperand = .none, guarded: Bool = false, id: Int = 5) -> WidgetCommand {
    WidgetCommand(ref: .device(id), action: action, operand: operand, guarded: guarded)
  }

  func testACoverWithStopDrawsUpStopDown() throws {
    let cover = tile("cover", primary: "open", secondary: [.position(value: 40, canStop: true)])
    let controls = WidgetTileControls.controls(cover, languages: ["en"])
    guard case .buttons(let buttons)? = controls.first, controls.count == 1 else { return XCTFail("expected one button strip") }
    XCTAssertEqual(buttons.map(\.icon), ["chevron-up", "square", "chevron-down"])
    XCTAssertEqual(buttons.map { $0.command?.action }, ["setPosition", "stop", "setPosition"])
    XCTAssertEqual(buttons.map { $0.command?.operand }, [.number(100), WidgetOperand.none, .number(0)])
  }

  func testACoverThatCannotStopHasNoStopButton() {
    let cover = tile("cover", primary: "open", secondary: [.position(value: 40, canStop: false)])
    guard case .buttons(let buttons)? = WidgetTileControls.controls(cover, languages: ["en"]).first else { return XCTFail("no strip") }
    XCTAssertEqual(buttons.map(\.icon), ["chevron-up", "chevron-down"])
  }

  func testModesAreChipsWithTheCurrentOneSelected() {
    let options = ["home", "away", "night"].map { WatchTileModeOption(value: $0, label: $0.capitalized) }
    let thermostat = tile("climate", primary: nil, secondary: [.modes(current: "home", options: options)])
    guard case .chips(let chips, let selected, _)? = WidgetTileControls.controls(thermostat, languages: ["en"]).first else {
      return XCTFail("expected chips")
    }
    XCTAssertEqual(chips.map(\.label), ["Home", "Away", "Night"])
    XCTAssertEqual(selected, chips.first?.id)
    XCTAssertEqual(chips.map { $0.command?.operand }, [.text("home"), .text("away"), .text("night")])
    XCTAssertTrue(chips.allSatisfy { $0.command?.action == "setMode" })
  }

  func testASetpointIsAStepperWithRelativeSteps() {
    let hall = tile(
      "climate", primary: nil, secondary: [.setpoint(value: 21, unit: "°C", min: 10, max: 30, step: 0.5)])
    guard case .stepper(let minus, let value, let plus)? = WidgetTileControls.controls(hall, languages: ["en"]).first else {
      return XCTFail("expected a stepper")
    }
    XCTAssertEqual(value, "21 °C")
    XCTAssertEqual(minus.icon, "minus")
    XCTAssertEqual(plus.icon, "plus")
    XCTAssertEqual(minus.command, command("setSetpoint", .step(-1)))
    XCTAssertEqual(plus.command, command("setSetpoint", .step(1)))
  }

  func testAnUnreportedSetpointDrawsAnInertStepper() {
    let hall = tile("climate", primary: nil, secondary: [.setpoint(value: nil, unit: "°C", min: 10, max: 30, step: 0.5)])
    guard case .stepper(let minus, let value, let plus)? = WidgetTileControls.controls(hall, languages: ["en"]).first else {
      return XCTFail("expected a stepper")
    }
    XCTAssertEqual(value, "–")
    XCTAssertNil(minus.command)
    XCTAssertNil(plus.command)
  }

  func testLevelAndSpeedAreSteppers() {
    let lamp = tile("light", primary: nil, secondary: [.level(value: 40, step: 10), .speed(value: 50, steps: 4)])
    let controls = WidgetTileControls.controls(lamp, languages: ["en"])
    guard controls.count == 2, case .stepper(let lm, let lv, let lp) = controls[0], case .stepper(let sm, let sv, _) = controls[1]
    else { return XCTFail("expected two steppers") }
    XCTAssertEqual(lv, "40 %")
    XCTAssertEqual(lm.command?.action, "setLevel")
    XCTAssertEqual(lp.command?.operand, .step(1))
    XCTAssertEqual(sv, "50 %")
    XCTAssertEqual(sm.command?.action, "setSpeed")
  }

  func testASwitchDrawsOffOnFromTheStateWords() {
    let plug = tile("switch", primary: "turnOff")
    guard case .buttons(let buttons)? = WidgetTileControls.controls(plug, languages: ["en"]).first else { return XCTFail("no strip") }
    XCTAssertEqual(buttons.map(\.label), ["Off", "On"])
    XCTAssertEqual(buttons.map { $0.command?.action }, ["turnOff", "turnOn"])
  }

  func testGuardedTilesMarkEveryCommandGuarded() {
    let alarm = tile(
      "alarm", primary: "armAway", guarded: true,
      secondary: [.modes(current: "home", options: [WatchTileModeOption(value: "home", label: "Home"), WatchTileModeOption(value: "away", label: "Away")])])
    guard case .chips(let chips, _, _)? = WidgetTileControls.controls(alarm, languages: ["en"]).first else { return XCTFail("expected chips") }
    XCTAssertTrue(chips.allSatisfy { $0.command?.guarded == true })
  }

  func testACameraAndAGatedTileOfferNothing() {
    let secondary: [WatchTileSecondary] = [.position(value: 1, canStop: true)]
    XCTAssertEqual(WidgetTileControls.controls(tile("camera", secondary: secondary), languages: ["en"]), [])
    XCTAssertEqual(WidgetTileControls.controls(tile("cover", gated: true, secondary: secondary), languages: ["en"]), [])
    XCTAssertFalse(WidgetTileControls.offers(tile: tile("cover", gated: true, secondary: secondary), command: command("stop")))
  }

  // MARK: offers

  func testOffersTheCommandsTheTileCarriesAndNoOther() {
    let cover = tile("cover", primary: "open", secondary: [.position(value: 40, canStop: true)])
    XCTAssertTrue(WidgetTileControls.offers(tile: cover, command: command("setPosition", .number(100))))
    XCTAssertTrue(WidgetTileControls.offers(tile: cover, command: command("stop")))
    XCTAssertTrue(WidgetTileControls.offers(tile: cover, command: command("open")))
    XCTAssertFalse(WidgetTileControls.offers(tile: cover, command: command("setLevel", .number(50))))
    XCTAssertFalse(WidgetTileControls.offers(tile: cover, command: command("setPosition", .number(140))))
    XCTAssertFalse(WidgetTileControls.offers(tile: cover, command: command("setPosition", .number(10), id: 6)))
    let fixed = tile("cover", primary: nil, secondary: [.position(value: 40, canStop: false)])
    XCTAssertFalse(WidgetTileControls.offers(tile: fixed, command: command("stop")))
  }

  func testAModeThatLeftTheListIsNotOffered() {
    let one = tile("climate", primary: nil, secondary: [.modes(current: "home", options: [WatchTileModeOption(value: "home", label: "Home")])])
    XCTAssertTrue(WidgetTileControls.offers(tile: one, command: command("setMode", .text("home"))))
    XCTAssertFalse(WidgetTileControls.offers(tile: one, command: command("setMode", .text("away"))))
  }

  func testAGuardFlagThatDisagreesWithTheTileIsStale() {
    let lock = tile("lock", primary: "lock", guarded: true)
    XCTAssertTrue(WidgetTileControls.offers(tile: lock, command: command("lock", guarded: true)))
    XCTAssertFalse(WidgetTileControls.offers(tile: lock, command: command("lock", guarded: false)))
    let light = tile("light", primary: "turnOff")
    XCTAssertFalse(WidgetTileControls.offers(tile: light, command: command("turnOff", guarded: true)))
  }

  func testAPrimaryThatAsksIsGuardedEvenOnAnUnguardedTile() throws {
    let garage = tile("cover", primary: "open", confirm: .garageOpen)
    let primary = try XCTUnwrap(WidgetTileControls.primary(garage))
    XCTAssertTrue(primary.guarded)
    XCTAssertTrue(WidgetTileControls.offers(tile: garage, command: primary))
  }

  func testAPrimaryThatNeedsInputIsNotOffered() {
    let needsInput = WatchTile(
      ref: .device(5), authority: 5, kind: "lock", name: "Front gate", stateText: "Locked", value: nil, tone: .muted, guarded: true,
      primary: WatchTileAction(id: "unlock", label: "Unlock", confirm: nil, needsInput: true, local: false), primaryGated: false)
    XCTAssertNil(WidgetTileControls.primary(needsInput))
    XCTAssertFalse(WidgetTileControls.offers(tile: needsInput, command: command("unlock", guarded: true)))
  }

  func testAStepNeedsAValueToStartFrom() {
    let blank = tile("climate", primary: nil, secondary: [.setpoint(value: nil, unit: "°C", min: 10, max: 30, step: 0.5)])
    XCTAssertTrue(WidgetTileControls.offers(tile: blank, command: command("setSetpoint", .number(20))))
    XCTAssertFalse(WidgetTileControls.offers(tile: blank, command: command("setSetpoint", .step(1))))
  }
}
