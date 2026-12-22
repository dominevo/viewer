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
  var runs: [URLRequest] { requests.filter { $0.url?.path.hasSuffix("deviceTiles.run") == true } }
}

final class WidgetTileCommandTests: XCTestCase {
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "tok")

  private func tiles(
    kind: String = "climate", guarded: Bool = false, setpoint: String = "21", primary: String = "turnOff", confirm: String = "null"
  ) -> HTTPResponse {
    let tile = """
      {"v":1,"ref":{"kind":"device","deviceId":101},"authority":101,"kind":"\(kind)","name":"Hall thermostat","tone":"muted",
       "stateText":{"key":"s","params":{},"text":"Heating"},"value":null,"guarded":\(guarded),
       "primary":{"id":"\(primary)","label":{"key":"k","params":{},"text":"Off"},"confirm":\(confirm),"needsInput":false,"local":false},
       "primaryGated":false,
       "secondary":[{"type":"setpoint","value":\(setpoint),"unit":"°C","min":10,"max":30,"step":0.5}]}
      """
    return HTTPResponse(
      status: 200, body: Data(#"{"result":{"data":{"json":{"unchanged":false,"tiles":[\#(tile)],"revision":"r"}}}}"#.utf8))
  }

  private let okRun = HTTPResponse(status: 200, body: Data(#"{"result":{"data":{"json":{"status":"ok","pending":false}}}}"#.utf8))

  private func command(
    _ action: String, _ operand: WidgetOperand = .none, guarded: Bool = false, ref: WidgetCommandRef = .device(101)
  ) -> WidgetCommand {
    WidgetCommand(ref: ref, action: action, operand: operand, guarded: guarded, slot: Self.hub)
  }

  /// The hub the commands of these specs were read from, and the one the phone is signed in to.
  fileprivate static let hub = "hub-a"

  func testACommandThatAsksFirstIsNeverRunFromAWidget() async {
    let hub = FakeHub([tiles(), okRun])
    let asks = WidgetCommand(ref: .device(101), action: "unlock", guarded: true, slot: Self.hub, confirm: "unlock")
    let outcome = await WidgetTileCommand.run(
      command: asks, unlocked: true, credentials: credentials, http: hub, signedInSlot: Self.hub)
    XCTAssertEqual(outcome, .needsApp)
    XCTAssertTrue(hub.requests.isEmpty, "no tile read, nothing run, even on an unlocked phone")
    let control = WidgetCommand(ref: .device(101), action: "control:setLevel", operand: .number(5), slot: Self.hub, confirm: "siren")
    let again = await WidgetTileCommand.run(
      command: control, unlocked: true, credentials: credentials, http: hub, signedInSlot: Self.hub)
    XCTAssertEqual(again, .needsApp)
    XCTAssertTrue(hub.requests.isEmpty)
  }

  func testAButtonWhoseCommandAsksFirstOpensTheDevicePageInsteadOfRunning() {
    let asks = WidgetCommand(ref: .device(101), action: "unlock", slot: Self.hub, confirm: "unlock")
    let plain = WidgetCommand(ref: .device(101), action: "turnOff", slot: Self.hub)
    XCTAssertEqual(WidgetDeepLink.effectiveAction(.deviceRun, asks), .deviceOpen)
    XCTAssertEqual(WidgetDeepLink.effectiveAction(.deviceRun, plain), .deviceRun)
    XCTAssertEqual(WidgetDeepLink.effectiveAction(.deviceRun, nil), .deviceRun)
    XCTAssertEqual(WidgetDeepLink.effectiveAction(.deviceRemote, asks), .deviceRemote)
  }

  func testAnUnstampedCommandIsNeverReadOrRun() async {
    let hub = FakeHub([tiles(), okRun])
    let bare = WidgetCommand(ref: .device(101), action: "turnOff")
    let outcome = await WidgetTileCommand.run(
      command: bare, unlocked: false, credentials: credentials, http: hub, signedInSlot: Self.hub)
    XCTAssertEqual(outcome, .unavailable)
    XCTAssertTrue(hub.requests.isEmpty, "no tile read, no run")
  }

  func testADesignedWidgetReadStampsEveryValueCommandWithItsHub() {
    let bare = WidgetCommand(ref: .device(101), action: "turnOff")
    let data = WidgetData(values: ["main": WidgetValue(value: nil, command: bare), "none": WidgetValue(value: nil)])
    let stamped = data.stamped(slot: Self.hub)
    XCTAssertEqual(stamped.values["main"]?.command?.slot, Self.hub)
    XCTAssertNil(stamped.values["none"]?.command)
  }

  func testAHubPayloadCannotNameItsOwnSlot() throws {
    let json = #"{"ref":{"kind":"device","deviceId":101},"action":"turnOff","slot":"hub-a"}"#
    let value = try JSONDecoder().decode(
      WidgetValue.self, from: Data(#"{"value":null,"command":\#(json)}"#.utf8))
    XCTAssertNotNil(value.command)
    XCTAssertNil(value.command?.slot)
    XCTAssertEqual(value.stamped(slot: "hub-b").command?.slot, "hub-b")
  }

  private func sent(_ request: URLRequest) throws -> [String: Any] {
    let body = try XCTUnwrap(request.httpBody)
    return try XCTUnwrap((try JSONSerialization.jsonObject(with: body) as? [String: [String: Any]])?["json"])
  }

  func testRereadsTheTileThenRunsTheCommand() async throws {
    let hub = FakeHub([tiles(), okRun])
    let outcome = await WidgetTileCommand.run(
      command: command("setSetpoint", .number(22)), unlocked: false, credentials: credentials, http: hub)
    XCTAssertEqual(outcome, .done)
    XCTAssertEqual(hub.requests.count, 2)
    XCTAssertTrue(hub.requests[0].url?.path.hasSuffix("deviceTiles.getTiles") == true)
    let body = try sent(try XCTUnwrap(hub.runs.first))
    XCTAssertEqual(body["action"] as? String, "setSetpoint")
    XCTAssertEqual(body["value"] as? Double, 22)
    XCTAssertNil(body["unlocked"])
  }

  func testACommandStampedForAnotherHubIsNeverReadOrRun() async {
    let hub = FakeHub([tiles(), okRun])
    let stamped = WidgetCommand(ref: .device(101), action: "setSetpoint", operand: .number(22), guarded: false, slot: "hub-a")
    let other = await WidgetTileCommand.run(
      command: stamped, unlocked: false, credentials: credentials, http: hub, signedInSlot: "hub-b")
    XCTAssertEqual(other, .unavailable)
    let none = await WidgetTileCommand.run(
      command: stamped, unlocked: false, credentials: credentials, http: hub, signedInSlot: nil)
    XCTAssertEqual(none, .unavailable)
    XCTAssertTrue(hub.requests.isEmpty, "not even the tile is read")
    let same = await WidgetTileCommand.run(
      command: stamped, unlocked: false, credentials: credentials, http: hub, signedInSlot: "hub-a")
    XCTAssertEqual(same, .done)
  }

  func testTheSlotTravelsInTheCommandString() throws {
    let stamped = WidgetCommand(ref: .device(101), action: "turnOn", slot: "hub-a")
    XCTAssertEqual(WidgetCommand(json: try XCTUnwrap(stamped.json))?.slot, "hub-a")
    XCTAssertFalse(try XCTUnwrap(WidgetCommand(ref: .device(1), action: "turnOn").json).contains("slot"))
  }

  func testACommandTheTileNoLongerOffersIsStaleAndNothingIsSent() async {
    let hub = FakeHub([tiles()])
    let outcome = await WidgetTileCommand.run(
      command: command("setMode", .text("away")), unlocked: false, credentials: credentials, http: hub)
    XCTAssertEqual(outcome, .refused(.stale))
    XCTAssertTrue(hub.runs.isEmpty)
  }

  func testAStepIsResolvedAgainstTheTileReadAtTapTime() async throws {
    let hub = FakeHub([tiles(setpoint: "21"), okRun])
    let outcome = await WidgetTileCommand.run(
      command: command("setSetpoint", .step(1)), unlocked: false, credentials: credentials, http: hub)
    XCTAssertEqual(outcome, .done)
    XCTAssertEqual(try sent(try XCTUnwrap(hub.runs.first))["value"] as? Double, 21.5)

    // The widget drew 21, the thermostat is at 24 now: the step starts from 24.
    let moved = FakeHub([tiles(setpoint: "24"), okRun])
    _ = await WidgetTileCommand.run(command: command("setSetpoint", .step(-2)), unlocked: false, credentials: credentials, http: moved)
    XCTAssertEqual(try sent(try XCTUnwrap(moved.runs.first))["value"] as? Double, 23)
  }

  func testAStepClampsAtTheEndOfTheRange() async throws {
    let hub = FakeHub([tiles(setpoint: "30"), okRun])
    _ = await WidgetTileCommand.run(command: command("setSetpoint", .step(1)), unlocked: false, credentials: credentials, http: hub)
    XCTAssertEqual(try sent(try XCTUnwrap(hub.runs.first))["value"] as? Double, 30)
  }

  func testAGuardedCommandWithoutUnlockNeedsTheAppAndSendsNothing() async {
    let hub = FakeHub([tiles(kind: "lock", guarded: true), okRun])
    let outcome = await WidgetTileCommand.run(
      command: command("turnOff", guarded: true), unlocked: false, credentials: credentials, http: hub)
    XCTAssertEqual(outcome, .needsApp)
    XCTAssertTrue(hub.runs.isEmpty)
  }

  func testAGuardedCommandWithUnlockStatesItToTheHub() async throws {
    let hub = FakeHub([tiles(kind: "lock", guarded: true), okRun])
    let outcome = await WidgetTileCommand.run(
      command: command("turnOff", guarded: true), unlocked: true, credentials: credentials, http: hub)
    XCTAssertEqual(outcome, .done)
    XCTAssertEqual(try sent(try XCTUnwrap(hub.runs.first))["unlocked"] as? Bool, true)
  }

  func testAPlainCommandOnATileThatBecameGuardedIsStale() async {
    let hub = FakeHub([tiles(guarded: true), okRun])
    let outcome = await WidgetTileCommand.run(
      command: command("setSetpoint", .number(20)), unlocked: true, credentials: credentials, http: hub)
    XCTAssertEqual(outcome, .refused(.stale))
    XCTAssertTrue(hub.runs.isEmpty)
  }

  func testAnUnreadableTileIsUnavailable() async {
    let hub = FakeHub([])
    let outcome = await WidgetTileCommand.run(command: command("turnOff"), unlocked: false, credentials: credentials, http: hub)
    XCTAssertEqual(outcome, .unavailable)
  }

  func testTheHubsRefusalIsPassedThrough() async {
    let refused = HTTPResponse(status: 200, body: Data(#"{"result":{"data":{"json":{"status":"refused","reason":"no-access"}}}}"#.utf8))
    let hub = FakeHub([tiles(), refused])
    let outcome = await WidgetTileCommand.run(command: command("turnOff"), unlocked: false, credentials: credentials, http: hub)
    XCTAssertEqual(outcome, .refused(.noAccess))
  }

  func testTheOppositeOfALockOrACoverPrimaryIsOfferedAsATileAction() async throws {
    for (primary, opposite) in [("lock", "unlock"), ("open", "close"), ("turnOn", "turnOff")] {
      let hub = FakeHub([tiles(kind: "cover", primary: primary), okRun])
      let outcome = await WidgetTileCommand.run(command: command(opposite), unlocked: false, credentials: credentials, http: hub)
      XCTAssertEqual(outcome, .done, "\(primary) -> \(opposite)")
      XCTAssertEqual(try sent(try XCTUnwrap(hub.runs.first))["action"] as? String, opposite)
    }
  }

  func testAStaleAnswerIsAnInfoLineNotAWarning() async throws {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("stale-\(UUID().uuidString)", isDirectory: true)
    let store = PushKitLogStore(directory: dir, maxEntries: 50, flushInterval: 60)
    let log = PushKitLog(subsystem: "test", source: "test", store: store)
    let stale = HTTPResponse(status: 200, body: Data(#"{"result":{"data":{"json":{"status":"refused","reason":"stale"}}}}"#.utf8))
    let hub = FakeHub([tiles(), stale])
    let outcome = await WidgetTileCommand.run(command: command("turnOff"), unlocked: false, credentials: credentials, http: hub, log: log)
    XCTAssertEqual(outcome, .refused(.stale))
    // A command the freshly read tile no longer offers is the same case: re-read and redraw.
    _ = await WidgetTileCommand.run(command: command("setMode", .text("away")), unlocked: false, credentials: credentials, http: FakeHub([tiles()]), log: log)
    store.flush()
    let all = store.readLogs(source: "test")
    let timing = all.filter { $0.message == "device command timing" }
    XCTAssertEqual(timing.count, 1, "only the command that reached the hub has a run to time")
    XCTAssertNotNil(timing.first?.metadata?["tileMs"])
    XCTAssertNotNil(timing.first?.metadata?["runMs"])
    let lines = all.filter { $0.message != "device command timing" }
    XCTAssertEqual(lines.count, 2)
    XCTAssertTrue(lines.allSatisfy { $0.level == "info" }, "\(lines.map(\.level))")
  }

  func testAnActionRefIsHandedToTheApp() async {
    let hub = FakeHub([tiles(), okRun])
    let outcome = await WidgetTileCommand.run(
      command: command("armAway", ref: .action("house-alarm")), unlocked: true, credentials: credentials, http: hub)
    XCTAssertEqual(outcome, .needsApp)
    XCTAssertTrue(hub.requests.isEmpty)
  }
}

extension WidgetTileCommand {
  /// The specs' own phone: signed in to the hub their commands were stamped with.
  fileprivate static func run(
    command: WidgetCommand, unlocked: Bool, credentials: ApiCredentials, http: HTTPSending, log: PushKitLog? = nil
  ) async -> WidgetPrimaryAction.Outcome {
    await run(
      command: command, unlocked: unlocked, credentials: credentials, http: http, log: log,
      signedInSlot: WidgetTileCommandTests.hub)
  }
}
