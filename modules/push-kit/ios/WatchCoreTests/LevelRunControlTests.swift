import XCTest

@testable import PushKitCore
@testable import WatchCore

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
}

/// A `control:<id>` action of a level design (a cover's open / stop / close, a control's buttons) runs through
/// `deviceTiles.runControl`, never through `run` (its action enum is closed): planning#1417.
final class LevelRunControlTests: XCTestCase {
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "tok")
  private static let hub = "hub-a"

  private func answer(_ json: String) -> HTTPResponse {
    HTTPResponse(status: 200, body: Data(#"{"result":{"data":{"json":\#(json)}}}"#.utf8))
  }

  private var ok: HTTPResponse { answer(#"{"status":"ok","tile":null,"pending":false}"#) }

  /// The tile a control is checked against at tap time.
  private func tile(role: String = "blind", guarded: Bool = false, id: Int = 104) -> HTTPResponse {
    answer(
      #"{"unchanged":false,"revision":"r","tiles":[{"ref":{"kind":"device","deviceId":\#(id)},"authority":\#(id),"kind":"cover","role":"\#(role)","name":"Side","tone":"muted","stateText":{"text":"Open"},"guarded":\#(guarded),"primary":null,"primaryGated":false,"secondary":[]}]}"#)
  }

  /// The three cover buttons the hub projector drew, as the widget hands them to the intent.
  private func coverCommands() throws -> [WidgetCommand] {
    let cover = try LevelInterpreterTests.device("cover", slot: Self.hub)
    let drawn = LevelInterpreter.draw(cover, cell: .row, width: 364, height: nil, locale: Locale(identifier: "en_US"), languages: ["en"])
    func commands(_ draw: WidgetDraw) -> [WidgetCommand] {
      switch draw {
      case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.flatMap(commands)
      case .slot(_, let inner): return commands(inner)
      case .button(_, let command, _): return command.map { [$0] } ?? []
      default: return []
      }
    }
    return commands(drawn).filter { $0.action.hasPrefix("control:") }
  }

  private func body(_ request: URLRequest) throws -> [String: Any] {
    let data = try XCTUnwrap(request.httpBody)
    return try XCTUnwrap((try JSONSerialization.jsonObject(with: data) as? [String: [String: Any]])?["json"])
  }

  private func run(_ command: WidgetCommand, unlocked: Bool = false, hub: FakeHub) async -> WidgetPrimaryAction.Outcome {
    await WidgetTileCommand.run(command: command, unlocked: unlocked, credentials: credentials, http: hub, signedInSlot: Self.hub)
  }

  func testACoverRunsOpenAndCloseThroughRunControlAfterReadingTheTileAndStopsWithoutReadingIt() async throws {
    let commands = try coverCommands()
    XCTAssertEqual(commands.map { $0.action }, ["control:cover.open", "control:cover.stop", "control:cover.close"])
    for (command, control) in zip(commands, ["cover.open", "cover.stop", "cover.close"]) {
      let stops = control == "cover.stop"
      let hub = FakeHub(stops ? [ok] : [tile(), ok])
      let outcome = await run(command, hub: hub)
      XCTAssertEqual(outcome, .done)
      let request = try XCTUnwrap(hub.requests.last)
      XCTAssertEqual(
        hub.requests.map { $0.url?.lastPathComponent }, stops ? ["deviceTiles.runControl"] : ["deviceTiles.getTiles", "deviceTiles.runControl"],
        "one read more than a stop, and no other")
      XCTAssertEqual(request.httpMethod, "POST")
      XCTAssertEqual(request.url?.path, "/trpc/deviceTiles.runControl")
      XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer tok")
      let sent = try body(request)
      XCTAssertEqual(sent["deviceId"] as? Int, 104)
      XCTAssertEqual(sent["controlId"] as? String, control)
      XCTAssertNil(sent["action"])
      XCTAssertNil(sent["value"])
      XCTAssertNil(sent["unlocked"])
      XCTAssertNotNil(sent["locale"])
    }
  }

  /// A button drawn before the cover asked (an older hub, a cover that became a garage) must not move it: only a redraw is due.
  func testAControlOfACoverThatAsksNowIsStaleAndNothingIsSentButAStopStillStops() async throws {
    let commands = try coverCommands()
    for answered in [tile(role: "garage", guarded: true), tile(role: "door")] {
      for command in [commands[0], commands[2]] {
        let hub = FakeHub([answered, ok])
        let outcome = await run(command, unlocked: true, hub: hub)
        XCTAssertEqual(outcome, .refused(.stale), command.action)
        XCTAssertEqual(hub.requests.map { $0.url?.lastPathComponent }, ["deviceTiles.getTiles"], command.action)
      }
    }
    // The tile that answered is another device's: what it says is not about this command.
    let other = FakeHub([tile(id: 7), ok])
    let elsewhere = await run(commands[0], hub: other)
    XCTAssertEqual(elsewhere, .refused(.stale))
    XCTAssertEqual(other.requests.count, 1)
    let hub = FakeHub([ok])
    let stopped = await run(WidgetCommand(ref: .device(104), action: "control:cover.stop", guarded: true, slot: Self.hub), unlocked: true, hub: hub)
    XCTAssertEqual(stopped, .done)
  }

  func testAnUnreachableHubSaysSoAfterOneRequest() async throws {
    let command = try XCTUnwrap(try coverCommands().first)
    for hub in [FakeHub([]), FakeHub([HTTPResponse(status: 500, body: Data()), ok])] {
      let outcome = await run(command, hub: hub)
      XCTAssertEqual(outcome, .unavailable)
      XCTAssertEqual(hub.requests.count, 1, "no second wait after a read that failed")
    }
  }

  func testTheHubsRefusalReachesTheCaller() async throws {
    let command = try XCTUnwrap(try coverCommands().first)
    for (reason, expected) in [("no-access", WatchRunRefusal.noAccess), ("stale", .stale), ("unavailable", .unavailable)] {
      let hub = FakeHub([tile(), answer(#"{"status":"refused","reason":"\#(reason)"}"#)])
      let outcome = await run(command, hub: hub)
      XCTAssertEqual(outcome, .refused(expected), reason)
    }
    let down = FakeHub([tile(), HTTPResponse(status: 500, body: Data())])
    let outcome = await run(command, hub: down)
    XCTAssertEqual(outcome, .unavailable)
  }

  func testAControlCommandOfAnotherHubOrWithoutASlotIsNeverSent() async throws {
    let open = try XCTUnwrap(try coverCommands().first)
    let hub = FakeHub([ok, ok])
    let bare = WidgetCommand(ref: open.ref, action: open.action)
    let unstamped = await run(bare, hub: hub)
    let other = await WidgetTileCommand.run(
      command: open, unlocked: false, credentials: credentials, http: hub, signedInSlot: "hub-b")
    XCTAssertEqual(unstamped, .unavailable)
    XCTAssertEqual(other, .unavailable)
    XCTAssertTrue(hub.requests.isEmpty)
  }

  func testAGuardedControlRunsOnlyFromTheUnlockedIntentAndStatesIt() async throws {
    let guarded = WidgetCommand(ref: .device(104), action: "control:cover.open", guarded: true, slot: Self.hub)
    let blocked = FakeHub([ok])
    let outcome = await run(guarded, unlocked: false, hub: blocked)
    XCTAssertEqual(outcome, .needsApp)
    XCTAssertTrue(blocked.requests.isEmpty)
    let stop = WidgetCommand(ref: .device(104), action: "control:cover.stop", guarded: true, slot: Self.hub)
    let hub = FakeHub([ok])
    let done = await run(stop, unlocked: true, hub: hub)
    XCTAssertEqual(done, .done)
    XCTAssertEqual(try body(try XCTUnwrap(hub.requests.first))["unlocked"] as? Bool, true)
  }

  func testAControlValueTravelsTypedAndAStepIsNotInvented() async throws {
    let number = WidgetCommand(ref: .device(104), action: "control:cover.position", operand: .number(40), slot: Self.hub)
    let text = WidgetCommand(ref: .device(104), action: "control:mode", operand: .text("eco"), slot: Self.hub)
    let step = WidgetCommand(ref: .device(104), action: "control:cover.position", operand: .step(1), slot: Self.hub)
    let hub = FakeHub([tile(), ok, tile(), ok, ok])
    _ = await run(number, hub: hub)
    _ = await run(text, hub: hub)
    let stepped = await run(step, hub: hub)
    XCTAssertEqual(try body(hub.requests[1])["value"] as? Double, 40)
    XCTAssertEqual(try body(hub.requests[3])["value"] as? String, "eco")
    XCTAssertEqual(hub.requests.count, 4, "a relative step has no tile value to start from: nothing is sent")
    XCTAssertEqual(stepped, .needsApp)
  }

  func testAnOscillationStepTravelsAsTheHubsIntentAndNothingIsComputedHere() async throws {
    let minus = WidgetCommand(ref: .device(104), action: "control:fan.oscillation.horizontal.from", operand: .step(-1), slot: Self.hub)
    let toggle = WidgetCommand(ref: .device(104), action: "control:fan.oscillation.vertical", operand: .text("toggle"), slot: Self.hub)
    let hub = FakeHub([tile(), ok, tile(), ok])
    let stepped = await run(minus, hub: hub)
    _ = await run(toggle, hub: hub)
    XCTAssertEqual(stepped, .done)
    XCTAssertEqual(try body(hub.requests[1])["value"] as? Double, -1)
    XCTAssertEqual(try body(hub.requests[3])["value"] as? String, "toggle")
  }

  func testAnOscillationStepOfAnyCountButOneNotchIsRefusedNotClamped() async {
    let hub = FakeHub([ok, ok, ok])
    for count in [0, 2, -3] {
      let command = WidgetCommand(ref: .device(104), action: "control:fan.oscillation.horizontal.to", operand: .step(count), slot: Self.hub)
      let outcome = await run(command, hub: hub)
      XCTAssertEqual(outcome, .needsApp, "step \(count)")
    }
    XCTAssertTrue(hub.requests.isEmpty)
  }

  func testAnActionRefForAControlIsNotRun() async {
    let hub = FakeHub([ok])
    let command = WidgetCommand(ref: .action("7"), action: "control:cover.open", slot: Self.hub)
    let outcome = await run(command, hub: hub)
    XCTAssertEqual(outcome, .needsApp)
    XCTAssertTrue(hub.requests.isEmpty)
  }

  func testTodaysActionsStillGoThroughRunAndTheStaleCheck() {
    // `offer` keeps refusing a control id: it is not loosened for it.
    let tile = WatchTilesWire.decodeTile(
      try? JSONSerialization.jsonObject(
        with: Data(
          #"{"v":1,"ref":{"kind":"device","deviceId":104},"authority":104,"kind":"cover","name":"Blind","tone":"muted","stateText":{"key":"s","params":{},"text":"Open"},"value":null,"guarded":false,"primary":null,"primaryGated":false,"secondary":[]}"#
            .utf8)))
    XCTAssertNotNil(tile)
    XCTAssertNil(WidgetTileControls.offer(tile: tile!, command: WidgetCommand(ref: .device(104), action: "control:cover.open")))
  }
}
