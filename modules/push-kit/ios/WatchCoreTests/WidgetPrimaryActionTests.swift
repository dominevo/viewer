import XCTest

@testable import PushKitCore
@testable import WatchCore

private final class ScriptedHub: HTTPSending, @unchecked Sendable {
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

final class WidgetPrimaryActionTests: XCTestCase {
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "tok")

  private func tilesBody(kind: String, guarded: Bool, confirm: String = "null", needsInput: Bool = false) -> HTTPResponse {
    let tile = """
      {"v":1,"ref":{"kind":"device","deviceId":101},"authority":101,"kind":"\(kind)","name":"Dev","tone":"muted",
       "stateText":{"key":"s","params":{},"text":"Off"},"value":null,"guarded":\(guarded),
       "primary":{"id":"turnOn","label":{"key":"k","params":{},"text":"On"},"confirm":\(confirm),"needsInput":\(needsInput),"local":false},
       "primaryGated":false}
      """
    return HTTPResponse(
      status: 200, body: Data(#"{"result":{"data":{"json":{"unchanged":false,"tiles":[\#(tile)],"revision":"r"}}}}"#.utf8))
  }

  private let okRun = HTTPResponse(status: 200, body: Data(#"{"result":{"data":{"json":{"status":"ok","pending":false}}}}"#.utf8))

  private func design(_ tap: WidgetTap) -> WidgetDesign {
    WidgetDesign(
      id: "d", name: "D", families: [.systemSmall], template: .deviceState,
      bindings: [WidgetDesign.primaryKey: WidgetBinding(deviceId: 101)], tap: tap)
  }

  private func tile(kind: String, guarded: Bool, confirm: String = "null") throws -> WatchTile {
    guard case .tiles(let list, _) = WatchTilesWire.decodeBatch(
      status: 200, data: tilesBody(kind: kind, guarded: guarded, confirm: confirm).body, expected: 1), let first = list[0]
    else { throw XCTSkip("fixture did not decode") }
    return first
  }

  func testAPlainDeviceRunsAndALockOrAlarmOpensTheApp() throws {
    XCTAssertEqual(
      WidgetTapPlan.resolve(design: design(.primaryAction), tile: try tile(kind: "light", guarded: false)),
      .run(deviceId: 101))
    XCTAssertEqual(
      WidgetTapPlan.resolve(design: design(.primaryAction), tile: try tile(kind: "lock", guarded: true, confirm: #""unlock""#)),
      .open)
    XCTAssertEqual(
      WidgetTapPlan.resolve(design: design(.primaryAction), tile: try tile(kind: "alarm", guarded: true, confirm: #""disarm""#)),
      .open)
    // A model that asks, on a tile the hub did not mark guarded, still opens the app.
    XCTAssertEqual(
      WidgetTapPlan.resolve(design: design(.primaryAction), tile: try tile(kind: "switch", guarded: false, confirm: #""unlock""#)),
      .open)
  }

  func testOnlyAPrimaryActionTapWithAReadableTileEverRuns() throws {
    let plain = try tile(kind: "light", guarded: false)
    for tap in [WidgetTap.openDevice, .openCameraLive, .openApp] {
      XCTAssertEqual(WidgetTapPlan.resolve(design: design(tap), tile: plain), .open)
    }
    XCTAssertEqual(WidgetTapPlan.resolve(design: design(.primaryAction), tile: nil), .open)
  }

  func testRunSendsThePrimaryActionOnce() async {
    let hub = ScriptedHub([tilesBody(kind: "light", guarded: false), okRun])
    let outcome = await WidgetPrimaryAction.run(deviceId: 101, credentials: credentials, http: hub)
    XCTAssertEqual(outcome, .done)
    XCTAssertEqual(hub.requests.map { $0.url?.path }, ["/trpc/deviceTiles.getTiles", "/trpc/deviceTiles.run"])
    XCTAssertEqual(hub.requests.last?.httpMethod, "POST")
    XCTAssertFalse(String(decoding: hub.requests.last?.httpBody ?? Data(), as: UTF8.self).contains("unlocked"))
  }

  func testRunNeverSendsForADeviceThatBecameGuarded() async {
    let hub = ScriptedHub([tilesBody(kind: "lock", guarded: true, confirm: #""unlock""#), okRun])
    let outcome = await WidgetPrimaryAction.run(deviceId: 101, credentials: credentials, http: hub)
    XCTAssertEqual(outcome, .needsApp)
    XCTAssertEqual(hub.requests.count, 1)
  }

  func testRunWithNoAnswerIsUnavailableAndRefusalIsKept() async {
    let offline = await WidgetPrimaryAction.run(deviceId: 101, credentials: credentials, http: ScriptedHub([]))
    XCTAssertEqual(offline, .unavailable)
    let refused = HTTPResponse(
      status: 200, body: Data(#"{"result":{"data":{"json":{"status":"refused","reason":"no-access"}}}}"#.utf8))
    let outcome = await WidgetPrimaryAction.run(
      deviceId: 101, credentials: credentials, http: ScriptedHub([tilesBody(kind: "light", guarded: false), refused]))
    XCTAssertEqual(outcome, .refused(.noAccess))
  }
}
