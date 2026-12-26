import XCTest

@testable import PushKitCore
@testable import WatchCore

/// `choiceFrom` (planning#1420): when a tile stands in for a grouped device the hub adds the container's id to the tile, and
/// every client hands it back UNCHANGED on `getDetail`, `run` and `runControl`. A tile without it sends the request it always
/// sent: the key is ABSENT, never null. These specs follow the value from the decoded tile to each request.
private final class FakeHub: HTTPSending, @unchecked Sendable {
  private(set) var requests: [URLRequest] = []
  private var answers: [HTTPResponse]
  init(_ answers: [HTTPResponse]) { self.answers = answers }
  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    requests.append(request)
    guard !answers.isEmpty else { throw URLError(.notConnectedToInternet) }
    return answers.removeFirst()
  }
  func calls(_ procedure: String) -> [URLRequest] { requests.filter { $0.url?.path.hasSuffix("deviceTiles.\(procedure)") == true } }
}

final class ChoiceFromTests: XCTestCase {
  private let hub = URL(string: "https://hub.example.com/base/")!
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "tok")
  private static let slot = "hub-a"

  // MARK: fixtures

  private func tileJSON(choiceFrom: String = "") -> String {
    """
    {"v":1,"ref":{"kind":"device","deviceId":101},"authority":101,"kind":"climate","name":"Kitchen","tone":"muted",
     "stateText":{"key":"s","params":{},"text":"Heating"},"value":null,"guarded":false,
     "primary":{"id":"turnOff","label":{"key":"k","params":{},"text":"Off"},"confirm":null,"needsInput":false,"local":false},
     "primaryGated":false,
     "secondary":[{"type":"setpoint","value":21,"unit":"C","min":10,"max":30,"step":0.5}]\(choiceFrom)}
    """
  }

  private func decoded(_ choiceFrom: String = "") throws -> WatchTile {
    let body = Data(#"{"result":{"data":{"json":{"unchanged":false,"tiles":[\#(tileJSON(choiceFrom: choiceFrom))],"revision":"r"}}}}"#.utf8)
    guard case .tiles(let list, _) = WatchTilesWire.decodeTiles(status: 200, data: body), let first = list.first else {
      throw XCTSkip("tile did not decode")
    }
    return first
  }

  private func tile(choiceFrom: Int?) -> WatchTile {
    WatchTile(
      ref: .device(101), authority: 101, kind: "climate", name: "Kitchen", stateText: "Heating", value: nil, tone: .muted,
      guarded: false, primary: WatchTileAction(id: "turnOff", label: "Off", confirm: nil, needsInput: false, local: false),
      primaryGated: false, secondary: [.setpoint(value: 21, unit: "C", min: 10, max: 30, step: 0.5)], choiceFrom: choiceFrom)
  }

  private func body(_ request: URLRequest?) throws -> [String: Any] {
    let data = try XCTUnwrap(request?.httpBody)
    return try XCTUnwrap((try JSONSerialization.jsonObject(with: data) as? [String: [String: Any]])?["json"])
  }

  private func query(_ request: URLRequest?) throws -> [String: Any] {
    let url = try XCTUnwrap(request?.url)
    let input = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "input" }?.value)
    return try XCTUnwrap((try JSONSerialization.jsonObject(with: Data(input.utf8)) as? [String: [String: Any]])?["json"])
  }

  // MARK: the decoded tile

  func testATileDecodesItsChoiceFromAndAnOlderOneHasNone() throws {
    XCTAssertEqual(try decoded(#","choiceFrom":300"#).choiceFrom, 300)
    XCTAssertNil(try decoded().choiceFrom, "a tile written by a hub that never sent it decodes, with none")
    XCTAssertNil(try decoded(#","choiceFrom":"x""#).choiceFrom, "a value that is no number is none, never a guess")
  }

  // MARK: the three requests

  func testRunSendsTheTilesChoiceFromAndLeavesTheKeyOutWithoutOne() throws {
    let with = tile(choiceFrom: 300)
    XCTAssertEqual(try body(WatchTilesWire.runRequest(hub: hub, token: "t", tile: with, locale: "en"))["choiceFrom"] as? Int, 300)
    let extra = WatchTileExtra(action: "setMode", value: "eco", label: "Eco")
    XCTAssertEqual(try body(WatchTilesWire.runRequest(hub: hub, token: "t", tile: with, extra: extra, locale: "en"))["choiceFrom"] as? Int, 300)
    let widget = WatchTilesWire.runRequest(
      hub: hub, token: "t", tile: with, action: "setSetpoint", value: .number(22), unlocked: true, locale: "en")
    XCTAssertEqual(try body(widget)["choiceFrom"] as? Int, 300)

    let without = tile(choiceFrom: nil)
    for request in [
      WatchTilesWire.runRequest(hub: hub, token: "t", tile: without, locale: "en"),
      WatchTilesWire.runRequest(hub: hub, token: "t", tile: without, action: "turnOff", value: nil, unlocked: false, locale: "en"),
    ] {
      let sent = try body(request)
      XCTAssertFalse(sent.keys.contains("choiceFrom"), "absent, not null")
      let raw = String(decoding: try XCTUnwrap(request?.httpBody), as: UTF8.self)
      XCTAssertFalse(raw.contains("choiceFrom"), raw)
    }
  }

  func testGetDetailSendsChoiceFromAsAQueryKeyOnlyWhenGiven() throws {
    let with = WatchTilesWire.detailRequest(hub: hub, token: "t", deviceId: 101, locale: "en", ifChangedSince: nil, choiceFrom: 300)
    XCTAssertEqual(try query(with)["choiceFrom"] as? Int, 300)
    let without = WatchTilesWire.detailRequest(hub: hub, token: "t", deviceId: 101, locale: "en", ifChangedSince: nil)
    XCTAssertFalse(try query(without).keys.contains("choiceFrom"))
    XCTAssertFalse(without?.url?.absoluteString.contains("choiceFrom") ?? true)
  }

  func testRunControlSendsChoiceFromFromTheDetailAndTheDesign() throws {
    let command = WatchControlCommand(controlId: "level", label: "Level", value: .number(40), confirm: nil)
    let detail = WatchTilesWire.controlRequest(
      hub: hub, token: "t", deviceId: 101, command: command, unlocked: false, locale: "en", choiceFrom: 300)
    XCTAssertEqual(try body(detail)["choiceFrom"] as? Int, 300)
    let plain = WatchTilesWire.controlRequest(hub: hub, token: "t", deviceId: 101, command: command, unlocked: false, locale: "en")
    XCTAssertFalse(try body(plain).keys.contains("choiceFrom"))

    let design = WatchTilesWire.runControlRequest(
      hub: hub, token: "t", deviceId: 101, controlId: "level", value: .number(40), unlocked: false, locale: "en", choiceFrom: 300)
    XCTAssertEqual(try body(design)["choiceFrom"] as? Int, 300)
    let bare = WatchTilesWire.runControlRequest(
      hub: hub, token: "t", deviceId: 101, controlId: "level", value: nil, unlocked: false, locale: "en")
    XCTAssertFalse(try body(bare).keys.contains("choiceFrom"))
  }

  // MARK: the command a widget carries (an App Intent parameter is its JSON)

  func testACommandKeepsItsChoiceFromThroughTheIntentParameter() throws {
    let command = WidgetCommand(ref: .device(101), action: "turnOff", slot: Self.slot, choiceFrom: 300)
    let json = try XCTUnwrap(command.json)
    XCTAssertEqual(WidgetCommand(json: json)?.choiceFrom, 300)
    XCTAssertEqual(WidgetCommand(json: json), command)
    XCTAssertEqual(command.stamped(slot: "hub-b").choiceFrom, 300, "restamping the hub keeps the choice")
    let plain = try XCTUnwrap(WidgetCommand(ref: .device(101), action: "turnOff").json)
    XCTAssertFalse(plain.contains("choiceFrom"), "a command with none encodes as it always did")
  }

  func testACommandWrittenBeforeTheFieldStillDecodes() throws {
    let old = #"{"ref":{"kind":"device","deviceId":101},"action":"turnOff","operand":{"kind":"none"},"guarded":false,"slot":"hub-a"}"#
    let command = try XCTUnwrap(WidgetCommand(json: old))
    XCTAssertNil(command.choiceFrom)
    XCTAssertEqual(command.slot, "hub-a")
  }

  func testCommandsBuiltFromATileCarryItsChoiceFrom() throws {
    let with = tile(choiceFrom: 300)
    XCTAssertEqual(WidgetTileControls.primary(with)?.choiceFrom, 300)
    for control in WidgetTileControls.controls(with) {
      for command in commands(of: control) { XCTAssertEqual(command.choiceFrom, 300) }
    }
    XCTAssertFalse(WidgetTileControls.controls(with).isEmpty)
    XCTAssertNil(WidgetTileControls.primary(tile(choiceFrom: nil))?.choiceFrom)
    XCTAssertEqual(LevelData.primaryCommand(with, slot: Self.slot)?.command.choiceFrom, 300)
    XCTAssertNil(LevelData.primaryCommand(tile(choiceFrom: nil), slot: Self.slot)?.command.choiceFrom)
    // The item the tiles source hands a design: the primary and the controls ride through the slot stamp.
    let item = WidgetTileItems.item(with, density: .extended, slot: Self.slot)
    guard case .command(let primary)? = item["primary"] else { return XCTFail("no primary command") }
    XCTAssertEqual(primary.choiceFrom, 300)
  }

  private func commands(of control: WidgetControl) -> [WidgetCommand] {
    switch control {
    case .buttons(let buttons): return buttons.compactMap(\.command)
    case .stepper(let minus, _, let plus, _): return [minus, plus].compactMap(\.command)
    case .chips(let chips, _, _): return chips.compactMap(\.command)
    case .slider(_, _, _, _, _, _, let command): return [command]
    }
  }

  func testALevelDesignCommandTakesTheChoiceFromTheTileItIsDrawnWith() throws {
    let design = WidgetDesign(id: "d101", name: "D", families: [.small], sources: [WidgetSource(deviceId: 101)], sizes: [.small: .spacer], tap: .openApp)
    let designed = WidgetCommand(ref: .device(101), action: "control:setpoint")
    let controls: [String: WidgetControl] = [
      "setpoint": .buttons([WidgetControlButton(id: "go", icon: nil, label: "Go", command: designed)])
    ]
    let drawn = LevelDevice(
      design: design, tile: tile(choiceFrom: 300), commands: ["go": designed], controls: controls, slot: Self.slot)
    let data = LevelData.data(drawn)
    guard case .command(let command)? = data.records["commands"]?["go"] else { return XCTFail("no command") }
    XCTAssertEqual(command.choiceFrom, 300)
    XCTAssertEqual(command.slot, Self.slot)
    guard case .controls(let stamped)? = data.records["controls"]?["setpoint"] else { return XCTFail("no control") }
    XCTAssertEqual(stamped.flatMap(commands(of:)).map(\.choiceFrom), [300])

    let own = LevelDevice(design: design, tile: tile(choiceFrom: nil), commands: ["go": designed], controls: controls, slot: Self.slot)
    guard case .command(let plain)? = LevelData.data(own).records["commands"]?["go"] else { return XCTFail("no command") }
    XCTAssertNil(plain.choiceFrom)
  }

  // MARK: a widget tap, end to end

  private func tiles(choiceFrom: String = "") -> HTTPResponse {
    HTTPResponse(
      status: 200,
      body: Data(#"{"result":{"data":{"json":{"unchanged":false,"tiles":[\#(tileJSON(choiceFrom: choiceFrom))],"revision":"r"}}}}"#.utf8))
  }

  private let okRun = HTTPResponse(status: 200, body: Data(#"{"result":{"data":{"json":{"status":"ok","pending":false}}}}"#.utf8))

  func testAWidgetTapReadsTheStandInTileByItsContainerAndRunsWithItsChoiceFrom() async throws {
    let fake = FakeHub([tiles(choiceFrom: #","choiceFrom":300"#), okRun])
    let command = WidgetCommand(ref: .device(101), action: "turnOff", slot: Self.slot, choiceFrom: 300)
    let outcome = await WidgetTileCommand.run(
      command: command, unlocked: false, credentials: credentials, http: fake, signedInSlot: Self.slot)
    XCTAssertEqual(outcome, .done)
    XCTAssertEqual(try query(fake.calls("getTiles").first)["deviceIds"] as? [Int], [300], "read through the id the tile stood in for")
    XCTAssertEqual(try body(fake.calls("run").first)["choiceFrom"] as? Int, 300)
  }

  func testAWidgetTapOnAPlainTileSendsNoChoiceFrom() async throws {
    let fake = FakeHub([tiles(), okRun])
    let command = WidgetCommand(ref: .device(101), action: "turnOff", slot: Self.slot)
    _ = await WidgetTileCommand.run(
      command: command, unlocked: false, credentials: credentials, http: fake, signedInSlot: Self.slot)
    XCTAssertEqual(try query(fake.calls("getTiles").first)["deviceIds"] as? [Int], [101])
    XCTAssertFalse(try body(fake.calls("run").first).keys.contains("choiceFrom"))
  }

  func testADesignControlTapRunsControlWithTheCommandsChoiceFrom() async throws {
    let chosen = FakeHub([tiles(choiceFrom: #","choiceFrom":300"#), okRun])
    let command = WidgetCommand(ref: .device(101), action: "control:level", operand: .number(40), slot: Self.slot, choiceFrom: 300)
    let outcome = await WidgetTileCommand.run(
      command: command, unlocked: false, credentials: credentials, http: chosen, signedInSlot: Self.slot)
    XCTAssertEqual(outcome, .done)
    XCTAssertEqual(try query(chosen.calls("getTiles").first)["deviceIds"] as? [Int], [300], "read through the id the tile stood in for")
    XCTAssertEqual(try body(chosen.calls("runControl").first)["choiceFrom"] as? Int, 300)

    let plain = FakeHub([tiles(), okRun])
    let bare = WidgetCommand(ref: .device(101), action: "control:level", operand: .number(40), slot: Self.slot)
    _ = await WidgetTileCommand.run(
      command: bare, unlocked: false, credentials: credentials, http: plain, signedInSlot: Self.slot)
    XCTAssertFalse(try body(plain.calls("runControl").first).keys.contains("choiceFrom"))
  }

  func testAPrimaryTapFromADesignWidgetRunsWithTheTilesChoiceFrom() async throws {
    let fake = FakeHub([tiles(choiceFrom: #","choiceFrom":300"#), okRun])
    let outcome = await WidgetPrimaryAction.run(deviceId: 300, credentials: credentials, http: fake)
    XCTAssertEqual(outcome, .done)
    XCTAssertEqual(try body(fake.calls("run").first)["choiceFrom"] as? Int, 300)
  }

  // MARK: a stand-in that changed after the widget was drawn

  private func answer(_ json: String) -> HTTPResponse {
    HTTPResponse(status: 200, body: Data(#"{"result":{"data":{"json":{"unchanged":false,"tiles":[\#(json)],"revision":"r"}}}}"#.utf8))
  }

  private func drawnForChild101() -> WidgetCommand {
    WidgetCommand(ref: .device(101), action: "turnOff", slot: Self.slot, choiceFrom: 300)
  }

  private func assertStaleWithoutARun(_ reread: String, file: StaticString = #filePath, line: UInt = #line) async {
    let fake = FakeHub([answer(reread), okRun])
    let outcome = await WidgetTileCommand.run(
      command: drawnForChild101(), unlocked: true, credentials: credentials, http: fake, signedInSlot: Self.slot)
    XCTAssertEqual(outcome, .refused(.stale), file: file, line: line)
    XCTAssertTrue(fake.calls("run").isEmpty, "a stale command sends nothing", file: file, line: line)
    XCTAssertTrue(fake.calls("runControl").isEmpty, file: file, line: line)
  }

  func testAContainerNowStandingInAnotherChildIsStaleAndRunsNothing() async {
    await assertStaleWithoutARun(
      tileJSON(choiceFrom: #","choiceFrom":300"#).replacingOccurrences(of: #""deviceId":101"#, with: #""deviceId":102"#)
        .replacingOccurrences(of: #""authority":101"#, with: #""authority":102"#))
  }

  func testAContainerThatNoLongerStandsInIsStaleAndRunsNothing() async {
    // The container's own tile: its own ref, and no choiceFrom.
    await assertStaleWithoutARun(
      tileJSON().replacingOccurrences(of: #""deviceId":101"#, with: #""deviceId":300"#)
        .replacingOccurrences(of: #""authority":101"#, with: #""authority":300"#))
  }

  func testAStandInThatBecameGuardedIsStaleAndRunsNothing() async {
    await assertStaleWithoutARun(
      tileJSON(choiceFrom: #","choiceFrom":300"#).replacingOccurrences(of: #""guarded":false"#, with: #""guarded":true"#))
  }

  // MARK: the watch's detail page

  func testTheDetailRouteCarriesTheChoiceFromOfTheTileItOpenedFrom() {
    XCTAssertEqual(
      WatchRoute.opening(101, containers: [], choiceFrom: 300), .deviceChosen(101, from: 300, focus: nil))
    XCTAssertEqual(
      WatchRoute.opening(101, containers: [], focus: .setpoint, choiceFrom: 300),
      .deviceChosen(101, from: 300, focus: .setpoint))
    XCTAssertEqual(WatchRoute.opening(101, containers: []), .device(101), "no choice, the route it always was")
    XCTAssertEqual(WatchRoute.opening(101, containers: [], focus: .setpoint), .deviceFocused(101, focus: .setpoint))
  }
}
