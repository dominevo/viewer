import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The edges of a Devices widget refresh: a read past one wire batch, a failed batch, a short answer, nothing to draw, no
/// credential, a pick of another hub.
final class DevicesWidgetReadsTests: XCTestCase {
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "tok")

  /// Answers `readValues` with each item's own device id, so an answer can be matched to what was asked.
  private final class Hub: HTTPSending, @unchecked Sendable {
    private let lock = NSLock()
    private(set) var requests = 0
    let status: (Int) -> Int
    let delay: (Int) -> UInt64
    let short: Bool
    init(status: @escaping (Int) -> Int = { _ in 200 }, delay: @escaping (Int) -> UInt64 = { _ in 0 }, short: Bool = false) {
      self.status = status
      self.delay = delay
      self.short = short
    }
    func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
    func exchange(_ request: URLRequest) async throws -> HTTPResponse {
      let url = try XCTUnwrap(request.url)
      let input = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "input" }?.value)
      let root = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(input.utf8)) as? [String: Any])
      let items = try XCTUnwrap((root["json"] as? [String: Any])?["items"] as? [[String: Any]])
      let ids = items.compactMap { $0["deviceId"] as? Int }
      lock.lock()
      requests += 1
      lock.unlock()
      let first = ids.first ?? 0
      try? await Task.sleep(nanoseconds: delay(first))
      let code = status(first)
      let answered = short ? Array(ids.dropLast()) : ids
      let list = answered.map { #"{"value":\#($0)}"# }.joined(separator: ",")
      if code == 401 { return HTTPResponse(status: code, body: Data(#"{"reason":"revoked"}"#.utf8)) }
      return HTTPResponse(status: code, body: Data(#"{"result":{"data":{"json":{"items":[\#(list)]}}}}"#.utf8))
    }
  }

  private func sources(_ count: Int) -> [WidgetSource] { (1...count).map { WidgetSource(key: "s\($0)", deviceId: $0, path: "p") } }

  private func numbers(_ values: [WidgetValue]) -> [Double?] { values.map { $0.value?.number } }

  func testMoreThanOneBatchKeepsTheOrderWhateverFinishesFirst() async {
    // The first batch is the slowest: it finishes last, and its answers still come first.
    let hub = Hub(delay: { $0 == 1 ? 80_000_000 : 0 })
    let answers = await HubWidgetValueSource(credentials: credentials, http: hub).values(for: sources(70))
    XCTAssertEqual(hub.requests, 3)
    XCTAssertEqual(numbers(answers), (1...70).map { Double($0) })
  }

  func testAFailedBatchFailsItsOwnItemsAndShiftsNothingAfterIt() async {
    let hub = Hub(status: { $0 == 33 ? 500 : 200 })
    let answers = await HubWidgetValueSource(credentials: credentials, http: hub).values(for: sources(70))
    XCTAssertEqual(answers.count, 70)
    XCTAssertEqual(numbers(Array(answers[0..<32])), (1...32).map { Double($0) })
    XCTAssertTrue(answers[32..<64].allSatisfy { $0.reason == .readFailed && $0.value == nil })
    XCTAssertEqual(numbers(Array(answers[64...])), (65...70).map { Double($0) })
  }

  func testAShortAnswerFailsItsBatchAndNothingIsMatchedByGuess() async {
    let answers = await HubWidgetValueSource(credentials: credentials, http: Hub(short: true)).values(for: sources(3))
    XCTAssertTrue(answers.allSatisfy { $0.reason == .readFailed })
  }

  func testASourceThatAnswersFewerThanAskedLeavesTheLastDevicesMissing() async {
    struct Short: WidgetValueSource {
      func values(for sources: [WidgetSource]) async -> [WidgetValue] { [WidgetValue(value: .number(1))] }
    }
    func design(_ id: Int) -> WidgetDesign {
      WidgetDesign(id: "d\(id)", name: "D", families: [.small], sources: [WidgetSource(deviceId: id)], sizes: [.small: .spacer], tap: .openApp)
    }
    let data = await WidgetData.read([design(1), design(2)], values: Short())
    XCTAssertEqual(data[0].values["main"]?.value, .number(1))
    XCTAssertEqual(data[1].values["main"]?.reason, .readFailed)
  }

  func testARefusedCredentialIsReportedOncePerRead() async {
    final class Count: @unchecked Sendable { var n = 0 }
    let count = Count()
    let source = HubWidgetValueSource(
      credentials: credentials, http: Hub(status: { _ in 401 }), onCredentialRefused: { _, _ in count.n += 1 })
    let answers = await source.values(for: sources(70))
    XCTAssertTrue(answers.allSatisfy { $0.reason == .readFailed })
    XCTAssertEqual(count.n, 1, "three concurrent batches, one report")
  }

  func testNoCredentialReadsNothingAndFailsEveryValue() async {
    let hub = Hub()
    let answers = await HubWidgetValueSource(credentials: nil, http: hub).values(for: sources(2))
    XCTAssertEqual(hub.requests, 0)
    XCTAssertEqual(answers.count, 2)
    XCTAssertTrue(answers.allSatisfy { $0.reason == .readFailed })
    let tiles = await HubWidgetTilesSource(credentials: nil, http: hub).tiles(deviceIds: [1])
    XCTAssertTrue(tiles.isEmpty)
  }

  private struct Down: HTTPSending {
    func send(_ request: URLRequest) async throws -> Int { throw URLError(.notConnectedToInternet) }
    func exchange(_ request: URLRequest) async throws -> HTTPResponse { throw URLError(.notConnectedToInternet) }
  }

  private struct NoTiles: WidgetTilesSource {
    func tiles(deviceIds: [Int]) async -> [WatchTile] { [] }
  }

  private final class Asked: @unchecked Sendable { var designs = 0; var tiles = 0 }

  private struct CountingTiles: WidgetTilesSource {
    let asked: Asked
    func tiles(deviceIds: [Int]) async -> [WatchTile] { asked.tiles += 1; return [] }
  }

  func testNoTilesDrawsNothingAndTheDesignCacheKeepsWhatItHeld() async throws {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("reads-\(UUID().uuidString)", isDirectory: true)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: dir) }
    let cache = LevelDesignCache(directory: dir)
    let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("Tests/Fixtures/levels/light.json")
    let root = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
    let entry: [String: Any] = [
      "unchanged": false, "deviceId": 1, "designVersion": "v1", "design": root["design"] as Any, "commands": root["commands"] as Any,
      "controls": root["controls"] as Any,
    ]
    cache.save(slot: "hub-a", designs: [1: try XCTUnwrap(LevelDesignsWire.whole(entry, id: 1, version: "v1"))])
    let drawn = await LevelDevicesRead.read(
      picks: ["hub-a:1"], signedInSlot: "hub-a", tiles: NoTiles(), values: HubWidgetValueSource(credentials: nil),
      designs: { ids, standIn in
        await LevelDesignsRead.read(
          credentials: self.credentials, deviceIds: ids, slot: "hub-a", cache: cache, http: Down(), languages: ["en"], standIn: standIn)
      }, log: nil)
    XCTAssertTrue(drawn.isEmpty)
    XCTAssertEqual(Array(cache.load(slot: "hub-a").keys), [1], "a refused design read leaves the cache as it was")
  }

  func testAPickOfAnotherHubAsksNothingOfAnyone() async {
    let asked = Asked()
    let drawn = await LevelDevicesRead.read(
      picks: ["hub-b:1"], signedInSlot: "hub-a", tiles: CountingTiles(asked: asked), values: HubWidgetValueSource(credentials: nil),
      designs: { _, _ in asked.designs += 1; return [:] }, log: nil)
    XCTAssertTrue(drawn.isEmpty)
    XCTAssertEqual(asked.tiles, 0)
    XCTAssertEqual(asked.designs, 0)
  }
}
