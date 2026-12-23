import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The fields a Devices widget binds for a tile (planning#1399, phase 3): the controls it draws, the command a tap runs and
/// the flags the trees read.
final class WidgetTileItemsTests: XCTestCase {
  private func tile(
    _ kind: String = "light", primary: String? = "turnOff", confirm: WatchTileConfirm? = nil, guarded: Bool = false,
    gated: Bool = false, secondary: [WatchTileSecondary] = [], remote: Bool = false
  ) -> WatchTile {
    WatchTile(
      ref: .device(5), authority: 5, kind: kind, name: "Kitchen", stateText: "On", value: nil, tone: .warning, guarded: guarded,
      primary: primary.map { WatchTileAction(id: $0, label: "Go", confirm: confirm, needsInput: false, local: false) },
      primaryGated: gated, secondary: secondary, remote: remote)
  }

  private func controls(_ item: WidgetItem) -> [WidgetControl] {
    if case .controls(let found)? = item["controls"] { return found }
    return []
  }

  private func flag(_ item: WidgetItem, _ key: String) -> Bool? {
    if case .flag(let value)? = item[key] { return value }
    return nil
  }

  func testAnExtendedItemCarriesTheControlsAndTheTapCommand() {
    let kitchen = tile(secondary: [.level(value: 60, step: 10)])
    let item = WidgetTileItems.item(kitchen, density: .extended, languages: ["en"])
    XCTAssertEqual(controls(item).count, 1)
    guard case .stepper(_, let value, _, _)? = controls(item).first else { return XCTFail("a dimmable light draws its level stepper") }
    XCTAssertEqual(value, "60 %")
    guard case .command(let command)? = item["primary"] else { return XCTFail("no primary command") }
    XCTAssertEqual(command.action, "turnOff")
    XCTAssertEqual(flag(item, "extended"), true)
    XCTAssertEqual(flag(item, "runnable"), true)
    XCTAssertEqual(flag(item, "guarded"), false)
  }

  func testATileWithARemoteCarriesTheRemoteFields() {
    let item = WidgetTileItems.item(tile(remote: true), languages: ["en"], slot: "hub-a")
    XCTAssertEqual(flag(item, "remote"), true)
    guard case .command(let target)? = item["remoteTarget"] else { return XCTFail("no remote target") }
    XCTAssertEqual(target.ref, .device(5))
    XCTAssertEqual(target.slot, "hub-a")
    guard case .text(let label)? = item["remoteLabel"] else { return XCTFail("no remote label") }
    XCTAssertEqual(label, "Remote")
    guard case .text(let word)? = WidgetTileItems.item(tile(remote: true), languages: ["it"])["remoteLabel"] else { return XCTFail("no label") }
    XCTAssertEqual(word, "Telecomando")
  }

  func testATileWithoutARemoteDrawsNoRemote() {
    let item = WidgetTileItems.item(tile(), languages: ["en"])
    XCTAssertEqual(flag(item, "remote"), false)
    XCTAssertNil(item["remoteTarget"])
  }

  func testTheWireDecodesTheRemoteFlagAndAbsentIsFalse() {
    func decoded(_ extra: String) -> WatchTile? {
      let json = "{\"ref\":{\"kind\":\"device\",\"deviceId\":3},\"authority\":3,\"name\":\"TV\",\"stateText\":{\"text\":\"On\"}\(extra)}"
      return WatchTilesWire.decodeTile(try? JSONSerialization.jsonObject(with: Data(json.utf8)))
    }
    XCTAssertEqual(decoded(",\"remote\":true")?.remote, true)
    XCTAssertEqual(decoded("")?.remote, false)
  }

  func testACompactItemDrawsNoControls() {
    let item = WidgetTileItems.item(tile(secondary: [.level(value: 60, step: 10)]), density: .compact, languages: ["en"])
    XCTAssertTrue(controls(item).isEmpty)
    XCTAssertEqual(flag(item, "extended"), false)
    XCTAssertNotNil(item["primary"], "a compact cell runs the primary on a tap")
  }

  func testAtMostTwoControlsAndTheLevelStepperBeatsThePowerToggle() {
    let thermostat = tile(
      "climate", primary: "turnOff",
      secondary: [
        .setpoint(value: 21, unit: "°C", min: 10, max: 30, step: 0.5),
        .modes(current: "heat", options: [WatchTileModeOption(value: "heat", label: "Heat"), WatchTileModeOption(value: "cool", label: "Cool")]),
      ])
    let shown = controls(WidgetTileItems.item(thermostat, density: .extended, languages: ["en"]))
    XCTAssertEqual(shown.count, 2)
    if case .buttons = shown[0] { XCTFail("the power toggle is the primary tap, not a third control") }
    // Without a stepper the toggle is a control.
    let plain = controls(WidgetTileItems.item(tile(), density: .extended, languages: ["en"]))
    XCTAssertEqual(plain.count, 1)
    if case .buttons = plain[0] {} else { XCTFail("a plain switch keeps its Off / On pair") }
  }

  func testAGuardedTileIsFlaggedAndKeepsItsGuardedCommand() {
    let gate = tile("lock", primary: "lock", guarded: true)
    let item = WidgetTileItems.item(gate, density: .compact, languages: ["en"])
    XCTAssertEqual(flag(item, "guarded"), true)
    guard case .command(let command)? = item["primary"] else { return XCTFail("a guarded tile without a confirm still has a primary") }
    XCTAssertTrue(command.guarded)
  }

  func testATileThatAsksBeforeItRunsCarriesAGuardedCommandForTheAuthenticatedIntent() {
    let unlock = tile("switch", primary: "unlock", confirm: .unlock)
    let item = WidgetTileItems.item(unlock, density: .compact, languages: ["en"])
    guard case .command(let command)? = item["primary"] else { return XCTFail("no primary command") }
    XCTAssertTrue(command.guarded, "a model that asks runs only from the unlocked-phone intent")
  }

  func testEveryCommandOfAnItemIsStampedWithTheHubItWasReadFrom() {
    let kitchen = tile(secondary: [.level(value: 60, step: 10)])
    let item = WidgetTileItems.item(kitchen, density: .extended, languages: ["en"], slot: "hub-a")
    guard case .command(let primary)? = item["primary"] else { return XCTFail("no primary command") }
    XCTAssertEqual(primary.slot, "hub-a")
    guard case .stepper(let minus, _, let plus, _)? = controls(item).first else { return XCTFail("no stepper") }
    XCTAssertEqual(minus.command?.slot, "hub-a")
    XCTAssertEqual(plus.command?.slot, "hub-a")
    let unstamped = WidgetTileItems.item(kitchen, density: .extended, languages: ["en"])
    guard case .command(let bare)? = unstamped["primary"] else { return XCTFail("no primary command") }
    XCTAssertNil(bare.slot)
  }

  func testATileThatNeedsACodeHasNoPrimaryAndIsNotRunnable() {
    let coded = WatchTile(
      ref: .device(5), authority: 5, kind: "lock", name: "Front gate", stateText: "Locked", value: nil, tone: .muted, guarded: true,
      primary: WatchTileAction(id: "unlock", label: "Go", confirm: nil, needsInput: true, local: false), primaryGated: false,
      secondary: [])
    let item = WidgetTileItems.item(coded, density: .compact, languages: ["en"])
    XCTAssertNil(item["primary"])
    XCTAssertEqual(flag(item, "runnable"), false)
  }

  func testACameraAndAGatedTileDrawNoControlsAndNoPrimary() {
    for gated in [tile("camera", primary: nil), tile(gated: true, secondary: [.level(value: 1, step: 1)])] {
      let item = WidgetTileItems.item(gated, density: .extended, languages: ["en"])
      XCTAssertTrue(controls(item).isEmpty)
      XCTAssertNil(item["primary"])
    }
  }
}
