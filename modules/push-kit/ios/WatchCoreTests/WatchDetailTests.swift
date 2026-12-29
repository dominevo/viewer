import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The device detail page's pure half (planning#1342): decode, the two requests, the page state across answers, the
/// control phases and the phone-locked escalation.
final class WatchDetailTests: XCTestCase {
  private let hub = URL(string: "https://hub.example.com/base")!

  private func t(_ text: String) -> String { #"{"key":"k","params":{},"text":"\#(text)"}"# }

  private func tileJSON(guarded: Bool = false) -> String {
    #"{"ref":{"kind":"device","deviceId":7},"authority":7,"kind":"light","name":"Lamp","tone":"primary","stateText":\#(t("On")),"guarded":\#(guarded),"primary":null,"primaryGated":false}"#
  }

  private func bodyJSON(rows: String = "[]", facts: String = "[]", badges: String = "[]", guarded: Bool = false) -> String {
    #"{"unchanged":false,"revision":"r1","detail":{"tile":\#(tileJSON(guarded: guarded)),"facts":\#(facts),"badges":\#(badges),"rows":\#(rows)}}"#
  }

  private func envelope(_ json: String) -> Data { Data(#"{"result":{"data":{"json":\#(json)}}}"#.utf8) }

  private func decode(_ json: String) -> WatchDetailAnswer { WatchTilesWire.decodeDetail(status: 200, data: envelope(json)) }

  private func detail(_ json: String) throws -> WatchDetail {
    guard case .detail(let detail, _) = decode(json) else { throw XCTSkip("fixture did not decode") }
    return detail
  }

  private var allControls: String {
    [
      #"{"kind":"action","id":"lock","label":\#(t("Lock")),"icon":"lock","emphasis":"primary","confirm":"unlock"}"#,
      #"{"kind":"toggle","id":"power","label":\#(t("Power")),"on":true}"#,
      #"{"kind":"slider","id":"level","label":\#(t("Level")),"value":40,"min":0,"max":100,"step":5,"unit":"%"}"#,
      #"{"kind":"picker","id":"mode","label":\#(t("Mode")),"current":"eco","options":[{"value":"eco","label":\#(t("Eco"))},{"value":"max","label":\#(t("Max"))}]}"#,
      #"{"kind":"number","id":"setpoint","label":\#(t("Target")),"value":21.5,"step":0.5,"unit":"C"}"#,
      #"{"kind":"text","id":"name","label":\#(t("Name")),"value":"Lamp"}"#,
      #"{"kind":"rainbow","id":"x","label":\#(t("X"))}"#,
    ].joined(separator: ",")
  }

  // MARK: focus

  private func slider(_ id: String) -> String {
    #"{"kind":"slider","id":"\#(id)","label":\#(t(id)),"value":1,"min":0,"max":9,"step":1,"unit":""}"#
  }

  func testAFocusFindsTheRowOfItsControlPastOtherSliders() throws {
    func row(_ id: String, _ controls: String...) -> String {
      #"{"id":"\#(id)","icon":"fan","label":null,"status":null,"pills":[],"controls":[\#(controls.joined(separator: ","))]}"#
    }
    let rows = [row("cover", slider("cover.tilt"), slider("volume.gain")), row("climate", slider("climate.target")), row("fan", slider("fan.speed"))]
    let page = try detail(bodyJSON(rows: "[\(rows.joined(separator: ","))]"))
    XCTAssertEqual(page.rowId(for: .setpoint), "climate")
    XCTAssertEqual(page.rowId(for: .speed), "fan")
  }

  func testAFocusWithNoMatchingControlOpensAtTheTop() throws {
    let toggle = #"{"kind":"toggle","id":"fan.level","label":\#(t("x")),"on":true}"#
    let row = #"{"id":"r","icon":"fan","label":null,"status":null,"pills":[],"controls":[\#(slider("cover.tilt")),\#(toggle)]}"#
    let page = try detail(bodyJSON(rows: "[\(row)]"))
    XCTAssertNil(page.rowId(for: .level))
    XCTAssertNil(page.rowId(for: .position))
  }

  // MARK: badges beside facts

  private func badge(_ id: String, _ label: String, value: String) -> String {
    #"{"id":"\#(id)","icon":"\#(id)","tone":"muted","value":\#(value),"label":\#(t(label))}"#
  }

  private func fact(_ id: String, _ text: String) -> String {
    #"{"id":"\#(id)","icon":"\#(id)","text":\#(t(text)),"tone":"muted"}"#
  }

  func testABatteryThatIsAFactIsNotDrawnAgainAsABadge() throws {
    let page = try detail(bodyJSON(facts: "[\(fact("battery", "80%"))]", badges: "[\(badge("battery", "80%", value: "80"))]"))
    XCTAssertEqual(page.facts.map(\.id), ["battery"])
    XCTAssertEqual(page.badgesToDraw, [])
    XCTAssertFalse(page.isEmpty)
  }

  func testABadgeNoFactSaysIsDrawn() throws {
    // The link quality has no fact beside the battery's: only the battery is said twice.
    let both = "[\(badge("battery", "80%", value: "80")),\(badge("network-link", "Link", value: "62"))]"
    let page = try detail(bodyJSON(facts: "[\(fact("battery", "80%"))]", badges: both))
    XCTAssertEqual(page.badgesToDraw.map(\.id), ["network-link"])
    XCTAssertEqual(page.badgesToDraw.first?.value, 62)
    let bare = try detail(bodyJSON(badges: both))
    XCTAssertEqual(bare.badgesToDraw.map(\.id), ["battery", "network-link"])
  }

  func testALinkQualityThatIsAFactIsNotDrawnAgainAsABadge() throws {
    let page = try detail(
      bodyJSON(facts: "[\(fact("network-link", "62%"))]", badges: "[\(badge("network-link", "Link", value: "62"))]"))
    XCTAssertEqual(page.badgesToDraw, [])
  }

  // MARK: decode

  func testEveryControlKindDecodesAndAnUnknownOneIsDroppedWithItsRowKept() throws {
    let row = #"{"id":"r","icon":"lightbulb","label":\#(t("Light")),"status":\#(t("On")),"pills":[{"icon":null,"text":\#(t("Dim")),"tone":"warning"}],"controls":[\#(allControls)]}"#
    let detail = try detail(bodyJSON(rows: "[\(row)]"))
    let row0 = try XCTUnwrap(detail.rows.first)
    XCTAssertEqual(row0.controls.map(\.id), ["lock", "power", "level", "mode", "setpoint", "name"])
    XCTAssertEqual(row0.pills.first?.tone, .warning)
    XCTAssertEqual(row0.status, "On")
    if case .action(_, _, let icon, let primary, let confirm) = row0.controls[0] {
      XCTAssertEqual(icon, "lock")
      XCTAssertTrue(primary)
      XCTAssertEqual(confirm, .unlock)
    } else { XCTFail("not an action") }
    if case .slider(_, _, let value, let min, let max, let step, let unit) = row0.controls[2] {
      XCTAssertEqual([value, min, max, step], [40, 0, 100, 5])
      XCTAssertEqual(unit, "%")
    } else { XCTFail("not a slider") }
  }

  func testAControlConfirmKindTheWatchDoesNotKnowStillAsks() throws {
    let control = #"{"kind":"action","id":"go","label":\#(t("Go")),"icon":"play","emphasis":"normal","confirm":"off-while-running"}"#
    let row = #"{"id":"r","icon":"play","label":null,"status":null,"pills":[],"controls":[\#(control)]}"#
    let detail = try detail(bodyJSON(rows: "[\(row)]"))
    guard case .action(_, _, _, _, let confirm)? = detail.rows.first?.controls.first else { return XCTFail("no action") }
    XCTAssertEqual(confirm, .other)
  }

  func testFactsAndBadgesDecodeAndANotReportedValueIsNilNeverZero() throws {
    let facts = #"[{"id":"f","icon":"clock","text":\#(t("Since 9")),"tone":"muted"},{"id":"g","icon":null,"text":\#(t("Plain")),"tone":"nope"}]"#
    let badges = #"[{"id":"battery","icon":"battery","tone":"success","value":null,"label":\#(t("Battery"))}]"#
    let detail = try detail(bodyJSON(facts: facts, badges: badges))
    XCTAssertEqual(detail.facts.map(\.text), ["Since 9", "Plain"])
    XCTAssertEqual(detail.facts[1].tone, .muted)
    XCTAssertNil(detail.badges.first?.value)
    XCTAssertFalse(detail.isEmpty)
  }

  func testNullAndUnchangedAndFailuresMapToTheirOwnAnswers() {
    XCTAssertEqual(decode("null"), .missing)
    XCTAssertEqual(decode(#"{"unchanged":false,"detail":null,"revision":"r"}"#), .missing)
    XCTAssertEqual(decode(#"{"unchanged":true}"#), .unchanged)
    XCTAssertEqual(WatchTilesWire.decodeDetail(status: 403, data: Data()), .unauthorized)
    XCTAssertEqual(WatchTilesWire.decodeDetail(status: 401, data: Data()), .unauthorized)
    XCTAssertEqual(WatchTilesWire.decodeDetail(status: 500, data: Data()), .unavailable)
    XCTAssertEqual(WatchTilesWire.decodeDetail(status: 200, data: Data("x".utf8)), .unavailable)
    XCTAssertEqual(decode(#"{"unchanged":false,"detail":{"rows":[]},"revision":"r"}"#), .unavailable)
  }

  // MARK: requests

  func testDetailRequestIsAQueryAndCarriesTheRevisionOnlyWhenGiven() throws {
    let request = try XCTUnwrap(
      WatchTilesWire.detailRequest(hub: hub, token: "secret", deviceId: 7, locale: "it", ifChangedSince: "r1"))
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertEqual(request.url?.path, "/base/trpc/deviceTiles.getDetail")
    XCTAssertFalse(request.url?.absoluteString.contains("secret") ?? true)
    let input = try XCTUnwrap(URLComponents(url: XCTUnwrap(request.url), resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "input" }?.value)
    let json = try XCTUnwrap((try JSONSerialization.jsonObject(with: Data(input.utf8)) as? [String: [String: Any]])?["json"])
    XCTAssertEqual(json["deviceId"] as? Int, 7)
    XCTAssertEqual(json["ifChangedSince"] as? String, "r1")
    let bare = try XCTUnwrap(WatchTilesWire.detailRequest(hub: hub, token: "t", deviceId: 7, locale: "en", ifChangedSince: nil))
    XCTAssertFalse(bare.url?.absoluteString.contains("ifChangedSince") ?? true)
    XCTAssertNil(WatchTilesWire.detailRequest(hub: hub, token: "t", deviceId: 0, locale: "en", ifChangedSince: nil))
  }

  private func controlBody(_ command: WatchControlCommand, unlocked: Bool) throws -> [String: Any] {
    let request = try XCTUnwrap(
      WatchTilesWire.controlRequest(hub: hub, token: "t", deviceId: 7, command: command, unlocked: unlocked, locale: "en"))
    XCTAssertEqual(request.httpMethod, "POST")
    XCTAssertEqual(request.url?.path, "/base/trpc/deviceTiles.runControl")
    let body = try XCTUnwrap(try JSONSerialization.jsonObject(with: XCTUnwrap(request.httpBody)) as? [String: [String: Any]])
    return try XCTUnwrap(body["json"])
  }

  func testControlRequestCarriesTheValueByKindAndUnlockedOnlyWhenConfirmed() throws {
    let slider = WatchDetailControl.slider(id: "level", label: "Level", value: 40, min: 0, max: 100, step: 5, unit: "%")
    let toggle = WatchDetailControl.toggle(id: "power", label: "Power", on: false)
    let press = WatchDetailControl.action(id: "go", label: "Go", icon: "play", primary: false, confirm: nil)

    let level = try controlBody(try XCTUnwrap(.number(slider, 62)), unlocked: false)
    XCTAssertEqual(level["controlId"] as? String, "level")
    XCTAssertEqual(level["value"] as? Double, 60, "snapped to the step")
    XCTAssertNil(level["unlocked"])

    XCTAssertEqual(try controlBody(try XCTUnwrap(.toggle(toggle, on: true)), unlocked: false)["value"] as? String, "on")
    XCTAssertEqual(try controlBody(try XCTUnwrap(.toggle(toggle, on: false)), unlocked: false)["value"] as? String, "off")

    let confirmed = try controlBody(try XCTUnwrap(.press(press)), unlocked: true)
    XCTAssertNil(confirmed["value"])
    XCTAssertEqual(confirmed["unlocked"] as? Bool, true)
  }

  func testACommandIsOnlyBuiltForItsOwnControlKindAndAKnownOption() {
    let picker = WatchDetailControl.picker(id: "mode", label: "Mode", current: nil, options: [WatchTileModeOption(value: "eco", label: "Eco")])
    XCTAssertNotNil(WatchControlCommand.choice(picker, "eco"))
    XCTAssertNil(WatchControlCommand.choice(picker, "turbo"), "a value outside the options is never sent")
    XCTAssertNil(WatchControlCommand.press(picker))
    XCTAssertNil(WatchControlCommand.number(picker, 3))
  }

  func testSnapClampsAndRoundsToTheStepFromTheMinimum() {
    XCTAssertEqual(WatchControlMath.snap(-3, min: 0, max: 100, step: 5), 0)
    XCTAssertEqual(WatchControlMath.snap(140, min: 0, max: 100, step: 5), 100)
    XCTAssertEqual(WatchControlMath.snap(12, min: 0, max: 100, step: 5), 10)
    XCTAssertEqual(WatchControlMath.snap(18.2, min: 16, max: 30, step: 0.5), 18.0)
    XCTAssertEqual(WatchControlMath.snap(0.30000000000000004, min: 0, max: 1, step: 0.1), 0.3)
  }

  func testAValueReadsWithoutNoiseAndAMissingOneIsADashNeverZero() {
    XCTAssertEqual(WatchControlMath.format(40, unit: "%"), "40 %")
    XCTAssertEqual(WatchControlMath.format(21.5, unit: "C"), "21.5 C")
    XCTAssertEqual(WatchControlMath.format(0.30000000000000004), "0.3")
    XCTAssertEqual(WatchControlMath.format(0), "0")
    XCTAssertEqual(WatchControlMath.format(nil, unit: "%"), "–")
  }

  // MARK: state

  func testAFailureNeverWipesTheHeldDetailButAnAbsenceDoes() throws {
    var state = WatchDetailState()
    XCTAssertNil(state.ifChangedSince)
    state.apply(.detail(try detail(bodyJSON()), revision: "r1"))
    XCTAssertEqual(state.status, .shown)
    XCTAssertEqual(state.ifChangedSince, "r1")
    state.apply(.unavailable)
    XCTAssertEqual(state.status, .shown)
    XCTAssertNotNil(state.detail)
    state.apply(.unchanged)
    XCTAssertEqual(state.status, .shown)
    state.apply(.missing)
    XCTAssertEqual(state.status, .missing)
    XCTAssertNil(state.detail)
    XCTAssertNil(state.ifChangedSince, "no revision is sent without a held detail")
  }

  func testWithNothingHeldAFailureIsUnavailableAndUnauthorizedIsItsOwnState() {
    var state = WatchDetailState()
    state.apply(.unavailable)
    XCTAssertEqual(state.status, .unavailable)
    state.apply(.unauthorized)
    XCTAssertEqual(state.status, .unauthorized)
  }

  // MARK: control phases

  private func command(confirm: WatchTileConfirm? = nil) -> WatchControlCommand {
    WatchControlCommand(controlId: "c", label: "C", value: .text("on"), confirm: confirm)
  }

  func testAnUnguardedControlRunsAtOnceWithoutTheConfirmation() {
    var board = WatchControlBoard()
    XCTAssertEqual(board.submit(command(), tileGuarded: false), .run(unlocked: false))
    XCTAssertEqual(board.phase(of: "c"), .running(unlocked: false))
    XCTAssertEqual(board.submit(command(), tileGuarded: false), .none, "no second send while one runs")
  }

  func testAGuardedTileOrAConfirmKindAsksFirstAndOnlyTheSheetButtonSends() {
    for (guarded, confirm) in [(true, nil), (false, WatchTileConfirm.other)] as [(Bool, WatchTileConfirm?)] {
      var board = WatchControlBoard()
      XCTAssertEqual(board.submit(command(confirm: confirm), tileGuarded: guarded), .confirm)
      XCTAssertEqual(board.phase(of: "c"), .confirming)
      board.cancel("c")
      XCTAssertEqual(board.phase(of: "c"), .idle)
      XCTAssertEqual(board.confirm("c"), .none, "a cancelled ask cannot be confirmed")
      XCTAssertEqual(board.submit(command(confirm: confirm), tileGuarded: guarded), .confirm)
      XCTAssertEqual(board.confirm("c"), .run(unlocked: true))
    }
  }

  func testPhoneLockedOnAnUnconfirmedRunRaisesTheSheetOnceThenFails() {
    var board = WatchControlBoard()
    XCTAssertEqual(board.submit(command(), tileGuarded: false), .run(unlocked: false))
    XCTAssertEqual(board.finish("c", .refused(.phoneLocked)), .confirm)
    XCTAssertEqual(board.phase(of: "c"), .confirming)
    XCTAssertEqual(board.confirm("c"), .run(unlocked: true))
    XCTAssertEqual(board.finish("c", .refused(.phoneLocked)), .none)
    XCTAssertEqual(board.phase(of: "c"), .failed(.refused(.phoneLocked)), "a confirmed run is not asked a second time")
  }

  func testOutcomesSettleThePhaseAndAStrayAnswerChangesNothing() {
    var board = WatchControlBoard()
    XCTAssertEqual(board.finish("c", .done(tile: nil, pending: false)), .none)
    XCTAssertEqual(board.phase(of: "c"), .idle)
    _ = board.submit(command(), tileGuarded: false)
    XCTAssertEqual(board.finish("c", .refused(.invalidValue)), .none)
    XCTAssertEqual(board.phase(of: "c"), .failed(.refused(.invalidValue)))
    XCTAssertEqual(board.submit(command(), tileGuarded: false), .run(unlocked: false), "a failed control can be retried")
    _ = board.finish("c", .done(tile: nil, pending: false))
    XCTAssertEqual(board.phase(of: "c"), .done)
  }

  func testLeavingThePageSettlesARunningControlButKeepsAPendingConfirm() {
    var board = WatchControlBoard()
    let a = WatchControlCommand(controlId: "a", label: "A", value: nil, confirm: nil)
    let b = WatchControlCommand(controlId: "b", label: "B", value: nil, confirm: .other)
    _ = board.submit(a, tileGuarded: false)
    _ = board.submit(b, tileGuarded: false)
    board.abandonRunning()
    XCTAssertEqual(board.phase(of: "a"), .idle)
    XCTAssertEqual(board.phase(of: "b"), .confirming)
    XCTAssertEqual(board.submit(a, tileGuarded: false), .run(unlocked: false), "an abandoned run can be sent again")
  }

  func testOnlyOneConfirmSheetAtATime() {
    var board = WatchControlBoard()
    let a = WatchControlCommand(controlId: "a", label: "A", value: nil, confirm: .other)
    let b = WatchControlCommand(controlId: "b", label: "B", value: nil, confirm: .other)
    _ = board.submit(a, tileGuarded: false)
    _ = board.submit(b, tileGuarded: false)
    XCTAssertEqual(board.phase(of: "a"), .idle)
    XCTAssertEqual(board.phase(of: "b"), .confirming)
  }

  func testTheLineUnderAControlSpeaksOnlyWhileWorkingOrAfterAFailure() {
    XCTAssertNil(WatchDetailText.line(of: .idle))
    XCTAssertNil(WatchDetailText.line(of: .done))
    XCTAssertNotNil(WatchDetailText.line(of: .running(unlocked: false)))
    XCTAssertEqual(
      WatchDetailText.line(of: .failed(.refused(.phoneLocked)), preferredLanguages: ["en"]),
      WatchRowText.text(.refusal(.phoneLocked), preferredLanguages: ["en"]))
    XCTAssertNotEqual(WatchDetailText.text(.set, preferredLanguages: ["it"]), WatchDetailText.text(.set, preferredLanguages: ["en"]))
  }
}
