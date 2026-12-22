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
  /// The `known` map the request carried.
  func known(_ index: Int) throws -> [String: String] {
    let url = try XCTUnwrap(requests[index].url)
    let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
    let input = try XCTUnwrap(items.first { $0.name == "input" }?.value)
    let object = try JSONSerialization.jsonObject(with: Data(input.utf8))
    let root = try XCTUnwrap(object as? [String: Any])
    let payload = (root["json"] as? [String: Any]) ?? root
    return payload["known"] as? [String: String] ?? [:]
  }
}

/// `deviceTiles.getDeviceDesigns` (planning#1417): the envelope decoded whole, the cache per hub keyed by the design's version,
/// `unavailable` dropping a device, `failed` keeping what was drawn.
final class LevelDesignsReadTests: XCTestCase {
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "tok")
  private var directory: URL!

  override func setUp() {
    directory = FileManager.default.temporaryDirectory.appendingPathComponent("designs-\(UUID().uuidString)", isDirectory: true)
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
  }

  override func tearDown() { try? FileManager.default.removeItem(at: directory) }

  private func fixture(_ name: String) throws -> [String: Any] {
    let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("Tests/Fixtures/levels/\(name).json")
    return try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
  }

  private func whole(_ id: Int, _ version: String) throws -> [String: Any] {
    let root = try fixture("light")
    return [
      "unchanged": false, "deviceId": id, "designVersion": version, "design": root["design"] as Any, "commands": root["commands"] as Any,
      "controls": root["controls"] as Any,
    ]
  }

  private func answer(designs: [[String: Any]] = [], unavailable: [Int] = [], failed: [Int] = []) throws -> HTTPResponse {
    let json = try JSONSerialization.data(withJSONObject: ["designs": designs, "unavailable": unavailable, "failed": failed])
    let text = String(decoding: json, as: UTF8.self)
    return HTTPResponse(status: 200, body: Data(#"{"result":{"data":{"json":\#(text)}}}"#.utf8))
  }

  private func read(_ hub: FakeHub, ids: [Int], slot: String = "hub-a", cache: LevelDesignCache) async -> [Int: LevelDesign] {
    await LevelDesignsRead.read(credentials: credentials, deviceIds: ids, slot: slot, cache: cache, http: hub, languages: ["en"])
  }

  func testTheWholeEnvelopeDecodesAndUnavailableAndFailedAreTheirOwn() throws {
    let response = try answer(
      designs: [try whole(101, "v1"), ["unchanged": true, "deviceId": 102, "designVersion": "v7"]], unavailable: [103], failed: [104])
    let decoded = try XCTUnwrap(LevelDesignsWire.decode(status: 200, data: response.body))
    XCTAssertEqual(decoded.designs.map(\.deviceId), [101])
    XCTAssertEqual(decoded.unchanged, [102: "v7"])
    XCTAssertEqual(decoded.unavailable, [103])
    XCTAssertEqual(decoded.failed, [104])
  }

  func testABatchHoldsAtMost32DistinctDevices() {
    let ids = Array(0..<70) + [3, 5]
    XCTAssertEqual(LevelDesignsWire.batches(ids).map(\.count), [32, 32, 6])
  }

  func testTheSecondReadSendsTheHeldVersionsAndKeepsAnUnchangedDesign() async throws {
    let cache = LevelDesignCache(directory: directory)
    let first = await read(FakeHub([try answer(designs: [try whole(101, "v1")])]), ids: [101], cache: cache)
    XCTAssertEqual(first[101]?.version, "v1")
    let hub = FakeHub([try answer(designs: [["unchanged": true, "deviceId": 101, "designVersion": "v1"]])])
    let second = await read(hub, ids: [101], cache: cache)
    XCTAssertEqual(try hub.known(0), ["101": "v1"])
    XCTAssertEqual(second[101]?.version, "v1", "unchanged keeps the cached design")
  }

  func testUnavailableDropsTheDeviceAndFailedKeepsItsDesign() async throws {
    let cache = LevelDesignCache(directory: directory)
    _ = await read(FakeHub([try answer(designs: [try whole(101, "v1"), try whole(102, "v1")])]), ids: [101, 102], cache: cache)
    let next = await read(FakeHub([try answer(unavailable: [101], failed: [102])]), ids: [101, 102], cache: cache)
    XCTAssertNil(next[101])
    XCTAssertEqual(next[102]?.version, "v1")
    let after = await read(FakeHub([]), ids: [101, 102], cache: cache)
    XCTAssertEqual(Set(after.keys), [102], "the drop is persisted; an unanswered call keeps the rest")
  }

  func testTheCacheIsPerHubSlot() async throws {
    let cache = LevelDesignCache(directory: directory)
    _ = await read(FakeHub([try answer(designs: [try whole(101, "v1")])]), ids: [101], slot: "hub-a", cache: cache)
    let other = await read(FakeHub([]), ids: [101], slot: "hub-b", cache: cache)
    XCTAssertTrue(other.isEmpty, "a second hub never reads the first one's designs")
  }

  func testTwoWidgetsOnOneHubKeepEachOthersDesigns() async throws {
    let cache = LevelDesignCache(directory: directory)
    _ = await read(FakeHub([try answer(designs: [try whole(101, "v1")])]), ids: [101], cache: cache)
    _ = await read(FakeHub([try answer(designs: [try whole(102, "v1")])]), ids: [102], cache: cache)
    let offline = await read(FakeHub([]), ids: [101], cache: cache)
    XCTAssertEqual(offline[101]?.version, "v1", "the second widget's refresh did not erase the first one's design")
    let hub = FakeHub([try answer(designs: [["unchanged": true, "deviceId": 101, "designVersion": "v1"]])])
    _ = await read(hub, ids: [101], cache: cache)
    XCTAssertEqual(try hub.known(0), ["101": "v1"], "so the first widget refreshes by version, not in full")
  }

  func testRefreshesWritingAtTheSameTimeLoseNothing() async throws {
    let cache = LevelDesignCache(directory: directory)
    let designs = try (101..<141).map { id in try XCTUnwrap(LevelDesignsWire.whole(try whole(id, "v1"), id: id, version: "v1")) }
    DispatchQueue.concurrentPerform(iterations: designs.count) { index in
      cache.save(slot: "hub-a", designs: [designs[index].deviceId: designs[index]])
    }
    XCTAssertEqual(Set(cache.load(slot: "hub-a").keys), Set(101..<141))
  }

  func testADesignNobodyAskedForWithinTheRetentionIsPruned() async throws {
    let cache = LevelDesignCache(directory: directory)
    let old = try XCTUnwrap(LevelDesignsWire.whole(try whole(101, "v1"), id: 101, version: "v1"))
    let fresh = try XCTUnwrap(LevelDesignsWire.whole(try whole(102, "v1"), id: 102, version: "v1"))
    let then = Date(timeIntervalSince1970: 1_000_000)
    cache.save(slot: "hub-a", designs: [101: old], now: then)
    cache.save(slot: "hub-a", designs: [102: fresh], now: then.addingTimeInterval(LevelDesignCache.retention + 60))
    XCTAssertEqual(Set(cache.load(slot: "hub-a").keys), [102])
  }

  func testARefreshDoesNotOverwriteWhatAnotherWidgetStoredDuringItsNetworkCall() async throws {
    let cache = LevelDesignCache(directory: directory)
    let older = try XCTUnwrap(LevelDesignsWire.whole(try whole(101, "v1"), id: 101, version: "v1"))
    let newer = try XCTUnwrap(LevelDesignsWire.whole(try whole(101, "v2"), id: 101, version: "v2"))
    let readAt = Date(timeIntervalSince1970: 2_000_000)
    cache.save(slot: "hub-a", designs: [101: newer], now: readAt.addingTimeInterval(5))
    cache.save(slot: "hub-a", designs: [101: older], readAt: readAt, now: readAt.addingTimeInterval(9))
    XCTAssertEqual(cache.load(slot: "hub-a")[101]?.version, "v2")
    cache.save(slot: "hub-a", designs: [:], removed: [101], readAt: readAt, now: readAt.addingTimeInterval(9))
    XCTAssertEqual(cache.load(slot: "hub-a")[101]?.version, "v2")
  }

  func testAFailedCacheWriteIsLoggedWithCountsOnly() async throws {
    let store = PushKitLogStore(directory: directory.appendingPathComponent("log"), maxEntries: 50, flushInterval: 60)
    let log = PushKitLog(subsystem: "test", source: "test", store: store)
    try FileManager.default.createDirectory(
      at: directory.appendingPathComponent(LevelDesignCache.fileName), withIntermediateDirectories: true)
    let cache = LevelDesignCache(directory: directory)
    let design = try XCTUnwrap(LevelDesignsWire.whole(try whole(101, "v1"), id: 101, version: "v1"))
    cache.save(slot: "hub-a", designs: [101: design], log: log)
    store.flush()
    let lines = store.readLogs(source: "test")
    XCTAssertEqual(lines.map(\.message), ["level designs not saved"])
    XCTAssertEqual(lines.first?.metadata?["devices"], "1")
  }

  func testAnUnansweredBatchLogsItsReasonWithoutHostOrNames() async throws {
    let store = PushKitLogStore(directory: directory.appendingPathComponent("log"), maxEntries: 50, flushInterval: 60)
    let log = PushKitLog(subsystem: "test", source: "test", store: store)
    let refused = HTTPResponse(status: 503, body: Data())
    let cache = LevelDesignCache(directory: directory)
    for hub in [FakeHub([refused]), FakeHub([]), FakeHub([HTTPResponse(status: 200, body: Data("nope".utf8))])] {
      _ = await LevelDesignsRead.read(credentials: credentials, deviceIds: [101], slot: "hub-a", cache: cache, http: hub, languages: ["en"], log: log)
    }
    store.flush()
    let lines = store.readLogs(source: "test")
    XCTAssertEqual(lines.compactMap { $0.metadata?["reason"] }, ["status-503", "transport", "undecodable"])
    XCTAssertFalse(lines.contains { "\($0.message) \($0.metadata ?? [:])".contains("hub.example.com") })
  }

  func testAThirtyThreeDeviceWidgetAsksTwice() async throws {
    let cache = LevelDesignCache(directory: directory)
    let hub = FakeHub([try answer(), try answer()])
    _ = await read(hub, ids: Array(101..<134), cache: cache)
    XCTAssertEqual(hub.requests.count, 2)
  }
}

final class LevelWidgetPlanTests: XCTestCase {
  private func plan(_ kind: LevelWidgetKind, _ density: LevelWidgetDensity, _ size: LevelWidgetSize, devices: Int) -> LevelWidgetPlan {
    LevelWidgetPlan.make(kind: kind, density: density, size: size, frame: CGSize(width: 364, height: 382), devices: devices)
  }

  func testEachWidgetDrawsItsOwnCellAndHoldsAsManyAsItsGridHas() {
    XCTAssertEqual(plan(.device, .extended, .medium, devices: 5).slots, [.mediumFull])
    XCTAssertEqual(plan(.grid, .compact, .medium, devices: 20).slots.count, 8)
    XCTAssertEqual(Set(plan(.grid, .compact, .large, devices: 20).slots), [.tap])
    XCTAssertEqual(plan(.grid, .compact, .large, devices: 20).capacity, 16)
    XCTAssertEqual(plan(.grid, .extended, .medium, devices: 9).slots, [.small, .small])
    XCTAssertEqual(plan(.grid, .extended, .large, devices: 9).slots, Array(repeating: .row, count: 8))
    XCTAssertEqual(plan(.grid, .extended, .large, devices: 3).slots.count, 3)
  }
}
