import Foundation
import XCTest

@testable import PushKitCore

private final class SystemHub: HTTPSending, @unchecked Sendable {
  private(set) var requests: [URLRequest] = []
  private var replies: [HTTPResponse?]
  /// A nil reply is no network.
  init(_ replies: [HTTPResponse?]) { self.replies = replies }
  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    requests.append(request)
    guard let reply = replies.isEmpty ? nil : replies.removeFirst() else { throw URLError(.notConnectedToInternet) }
    return reply
  }
  var inputs: [String] { requests.compactMap { $0.url?.query?.removingPercentEncoding } }
}

final class SystemWireTests: XCTestCase {
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com/")!, token: "tok", loadedAt: SystemFixture.checked.addingTimeInterval(60))
  private var directory = URL(fileURLWithPath: NSTemporaryDirectory())
  private var cache: SystemCache { SystemCache(directory: directory) }
  private let now = SystemFixture.checked.addingTimeInterval(60)

  override func setUpWithError() throws {
    directory = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("system-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
  }
  override func tearDown() { try? FileManager.default.removeItem(at: directory) }

  private func ok(_ raw: [String: Any]) throws -> HTTPResponse { HTTPResponse(status: 200, body: try SystemFixture.body(raw)) }

  private func read(
    _ hub: SystemHub, _ view: SystemView, everyRow: Bool = false, afterTap: Bool = false, credentials: ApiCredentials? = nil, signedOut: Bool = false,
    now: Date? = nil, refused: CredentialRefusedHandler? = nil
  ) async -> SystemReading {
    await SystemReader(credentials: signedOut ? nil : credentials ?? self.credentials, slot: "a", http: hub, cache: cache, onCredentialRefused: refused)
      .read(view, everyRow: everyRow, afterTap: afterTap, locale: "it", now: now ?? self.now)
  }

  func testEachViewAsksItsOwnMethodWithTheBearerInTheHeaderOnly() throws {
    func query(_ view: SystemView) throws -> (String, String) {
      let request = try XCTUnwrap(SystemWire.request(.of(view, limit: 30, locale: "it"), credentials: credentials))
      XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer tok")
      XCTAssertFalse(request.url?.absoluteString.contains("tok") ?? true)
      return (try XCTUnwrap(request.url?.path), try XCTUnwrap(request.url?.query?.removingPercentEncoding))
    }
    XCTAssertTrue(try query(.batteries) == ("/trpc/deviceTiles.getDeviceAttention", #"input={"json":{"families":["batteries"],"limit":30,"locale":"it"}}"#))
    XCTAssertTrue(try query(.attention).1.contains(#"["batteries","consumables","offline"]"#))
    XCTAssertTrue(try query(.summary) == ("/trpc/deviceTiles.getSystemSummary", #"input={"json":{"locale":"it"}}"#))
    XCTAssertEqual(try query(.storage).0, "/trpc/deviceTiles.getSystemSummary")
    XCTAssertTrue(try query(.cluster) == ("/trpc/deviceTiles.getClusterSummary", #"input={"json":{}}"#))
    XCTAssertTrue(try query(.recordings) == ("/trpc/deviceTiles.getRecordingSummary", #"input={"json":{"limit":30}}"#))
  }

  func testTheBearerNeverTravelsInTheClear() {
    let clear = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "tok")
    XCTAssertNil(SystemWire.request(.of(.batteries, limit: 30, locale: "en"), credentials: clear))
  }

  func testLocaleIsOneTheHubHas() {
    XCTAssertEqual(SystemQuery.locale(["it-IT"]), "it")
    XCTAssertEqual(SystemQuery.locale(["de-DE", "it"]), "en")
    XCTAssertEqual(SystemQuery.locale([]), "en")
  }

  func testAShortListIsAskedOnceAndACutOneAgainWithEveryRow() async throws {
    let short = SystemHub([try ok(SystemFixture.batteries(30))])
    _ = await read(short, .batteries, everyRow: true)
    XCTAssertEqual(short.requests.count, 1)
    let cut = SystemHub([try ok(SystemFixture.batteries(30, total: 42)), try ok(SystemFixture.batteries(42))])
    guard case .answer(.attention(let answer)) = await read(cut, .batteries, everyRow: true) else { return XCTFail("no answer") }
    XCTAssertEqual(answer.family(.batteries).value?.rows.count, 42)
    XCTAssertTrue(cut.inputs[1].contains(#""limit":100"#))
    // The next refresh knows it needs them all.
    let next = SystemHub([try ok(SystemFixture.batteries(42))])
    _ = await read(next, .batteries, everyRow: true)
    XCTAssertEqual(next.requests.count, 1)
    XCTAssertTrue(next.inputs[0].contains(#""limit":100"#))
  }

  func testACircleNeverAsksForMoreThanThirtyRows() async throws {
    let hub = SystemHub([try ok(SystemFixture.batteries(30, total: 42))])
    _ = await read(hub, .batteries)
    XCTAssertEqual(hub.requests.count, 1)
  }

  func testNoNetworkKeepsTheLastAnswer() async throws {
    let raw = try SystemFixture.raw("cluster")
    _ = await read(SystemHub([try ok(raw)]), .cluster)
    let reading = await read(SystemHub([nil]), .cluster, now: now.addingTimeInterval(7200))
    XCTAssertEqual(reading, .answer(try SystemFixture.answer(.cluster, raw)))
    let failed = await read(SystemHub([HTTPResponse(status: 503, body: Data())]), .cluster)
    XCTAssertEqual(failed, .answer(try SystemFixture.answer(.cluster, raw)))
  }

  func testAnswersOlderThanAWeekAreNotShown() async throws {
    _ = await read(SystemHub([try ok(SystemFixture.raw("cluster"))]), .cluster)
    let reading = await read(SystemHub([nil]), .cluster, now: now.addingTimeInterval(8 * 24 * 3600))
    XCTAssertEqual(reading, .problem(.noAnswer))
  }

  func testNotAnAdministratorShowsNoEarlierNumbersThenOrLater() async throws {
    _ = await read(SystemHub([try ok(SystemFixture.raw("summary"))]), .summary)
    _ = await read(SystemHub([try ok(SystemFixture.raw("cluster"))]), .cluster)
    _ = await read(SystemHub([try ok(SystemFixture.raw("attention"))]), .batteries)
    let refused = try ok(["status": "refused", "reason": "not-admin"])
    let first = await read(SystemHub([refused]), .summary)
    XCTAssertEqual(first, .problem(.notAdmin))
    // Offline afterwards: the numbers are gone, of every summary an administrator got.
    let summary = await read(SystemHub([nil]), .summary)
    let cluster = await read(SystemHub([nil]), .cluster)
    XCTAssertEqual(summary, .problem(.noAnswer))
    XCTAssertEqual(cluster, .problem(.noAnswer))
    // The person's own devices are still theirs.
    guard case .answer = await read(SystemHub([nil]), .batteries) else { return XCTFail("the device list was lost") }
  }

  func testARevokedCredentialForgetsAndTellsTheSlot() async throws {
    _ = await read(SystemHub([try ok(SystemFixture.raw("attention"))]), .batteries)
    var told: [CredentialRefusal] = []
    let reply = HTTPResponse(status: 401, body: Data(#"{"reason":"revoked"}"#.utf8))
    let reading = await read(SystemHub([reply]), .batteries, refused: { why, _ in told.append(why) })
    XCTAssertEqual(reading, .problem(.signedOut))
    XCTAssertEqual(told, [.revoked])
    let later = await read(SystemHub([nil]), .batteries)
    XCTAssertEqual(later, .problem(.noAnswer))
  }

  func testAnExpiredCredentialKeepsTheLastAnswerWithItsTime() async throws {
    _ = await read(SystemHub([try ok(SystemFixture.raw("attention"))]), .batteries)
    let hub = SystemHub([])
    guard case .answer = await read(hub, .batteries, signedOut: true) else { return XCTFail("the last answer was lost") }
    XCTAssertTrue(hub.requests.isEmpty)
    let other = await read(hub, .cluster, signedOut: true)
    XCTAssertEqual(other, .problem(.signedOut))
  }

  func testAnOlderHubSaysSo() async {
    let reading = await read(SystemHub([HTTPResponse(status: 404, body: Data())]), .batteries)
    XCTAssertEqual(reading, .problem(.oldHub))
  }

  func testAnUnreadableBodyIsNoAnswer() async {
    let reading = await read(SystemHub([HTTPResponse(status: 200, body: Data("<html>".utf8))]), .batteries)
    XCTAssertEqual(reading, .problem(.noAnswer))
  }

  func testATapDrawsTheCurrentAnswerWithoutAskingAndAnOldOneAsks() async throws {
    _ = await read(SystemHub([try ok(SystemFixture.batteries(20))]), .batteries, everyRow: true)
    let still = SystemHub([])
    guard case .answer = await read(still, .batteries, everyRow: true, afterTap: true) else { return XCTFail("nothing drawn") }
    XCTAssertTrue(still.requests.isEmpty)
    let later = SystemHub([try ok(SystemFixture.batteries(20))])
    _ = await read(later, .batteries, everyRow: true, afterTap: true, now: now.addingTimeInterval(3600))
    XCTAssertEqual(later.requests.count, 1)
  }

  func testSigningOutRemovesTheAnswersOfThatServer() async throws {
    _ = await read(SystemHub([try ok(SystemFixture.raw("attention"))]), .batteries)
    SlotCaches.purge(slot: PushSlot(id: "a"), directory: directory)
    let reading = await read(SystemHub([nil]), .batteries)
    XCTAssertEqual(reading, .problem(.noAnswer))
  }

  func testARowOpensItsDeviceOrItsCamera() {
    XCTAssertEqual(WidgetDeepLink.url(for: .device(12), scheme: "app")?.absoluteString, "app://device/12")
    XCTAssertEqual(WidgetDeepLink.url(for: .camera(7), scheme: "app")?.absoluteString, "app://camera/7")
  }
}
