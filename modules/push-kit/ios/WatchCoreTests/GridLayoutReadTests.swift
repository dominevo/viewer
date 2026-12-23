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

/// A hub that never answers in time (it stops when cancelled).
private final class SlowHub: HTTPSending, @unchecked Sendable {
  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    try await Task.sleep(nanoseconds: 5_000_000_000)
    return HTTPResponse(status: 200, body: Data())
  }
}

/// Reading a saved grid (planning#1431): ONLY the hub's `{preset: null}` is a deleted grid. A failed read keeps the last good
/// copy and follows the widgets' stale path; the cache is per server.
final class GridLayoutReadTests: XCTestCase {
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "tok")
  private var directory: URL!

  override func setUp() {
    directory = FileManager.default.temporaryDirectory.appendingPathComponent("layouts-\(UUID().uuidString)", isDirectory: true)
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
  }

  override func tearDown() { try? FileManager.default.removeItem(at: directory) }

  private func preset(_ id: String = "grp_a", name: String = "Kitchen", cells: Int = 2) -> String {
    let body = (0..<cells).map { #"{"slot":\#($0),"span":1,"deviceId":\#(101 + $0)}"# }.joined(separator: ",")
    return #"{"id":"\#(id)","name":"\#(name)","family":"large","density":"extended","cells":[\#(body)],"version":1,"updatedAt":1}"#
  }

  private func reply(_ json: String, status: Int = 200) -> HTTPResponse {
    HTTPResponse(status: status, body: Data(#"{"result":{"data":{"json":\#(json)}}}"#.utf8))
  }

  private func read(_ hub: FakeHub, id: String = "grp_a", slot: String = "hub-a", cache: GridLayoutCache, credentials: ApiCredentials? = nil, log: PushKitLog? = nil) async -> GridLayoutOutcome {
    await GridLayoutRead.read(credentials: credentials ?? self.credentials, id: id, slot: slot, cache: cache, http: hub, log: log)
  }

  func testAFreshReadIsLiveAndCached() async throws {
    let cache = GridLayoutCache(directory: directory)
    let outcome = await read(FakeHub([reply(#"{"preset":\#(preset())}"#)]), cache: cache)
    guard case .found(let layout, let live) = outcome else { return XCTFail("a grid is found") }
    XCTAssertTrue(live)
    XCTAssertEqual(layout.cells.count, 2)
    XCTAssertEqual(cache.load(slot: "hub-a")["grp_a"]?.name, "Kitchen")
  }

  func testANullPresetIsDeletedAndTheCachedCopyGoes() async throws {
    let cache = GridLayoutCache(directory: directory)
    _ = await read(FakeHub([reply(#"{"preset":\#(preset())}"#)]), cache: cache)
    let outcome = await read(FakeHub([reply(#"{"preset":null}"#)]), cache: cache)
    guard case .deleted = outcome else { return XCTFail("null is deleted") }
    XCTAssertNil(cache.load(slot: "hub-a")["grp_a"])
  }

  func testAFailedReadKeepsTheLastGoodGridInsteadOfCallingItDeleted() async throws {
    let cache = GridLayoutCache(directory: directory)
    _ = await read(FakeHub([reply(#"{"preset":\#(preset(name: "Kitchen"))}"#)]), cache: cache)
    let failures: [[HTTPResponse]] = [
      [],  // no network
      [reply("{}", status: 500)],  // the hub errored
      [reply("{}")],  // an answer with no preset
      [HTTPResponse(status: 200, body: Data("nope".utf8))],
      [reply(#"{"preset":{"id":"grp_a","name":"x","family":"tiny","density":"extended","cells":[]}}"#)],  // a record this build cannot use
    ]
    for answers in failures {
      let outcome = await read(FakeHub(answers), cache: cache)
      guard case .found(let layout, let live) = outcome else { return XCTFail("a failed read keeps the grid: \(answers.count)") }
      XCTAssertFalse(live)
      XCTAssertEqual(layout.name, "Kitchen")
    }
    XCTAssertNotNil(cache.load(slot: "hub-a")["grp_a"], "a failed read never empties the cache")
  }

  func testAFailedReadWithNothingCachedIsUnreadableNotDeleted() async throws {
    let outcome = await read(FakeHub([reply("{}", status: 503)]), cache: GridLayoutCache(directory: directory))
    guard case .unreadable = outcome else { return XCTFail("nothing to keep: unreadable") }
    switch GridLayoutResolve.decide(outcome, size: .large, frame: CGSize(width: 338, height: 354)) {
    case .message(let message): XCTAssertEqual(message, .unreadable)
    case .show: XCTFail()
    }
  }

  func testNoCredentialReadsTheCacheAndNeverTheHub() async throws {
    let cache = GridLayoutCache(directory: directory)
    _ = await read(FakeHub([reply(#"{"preset":\#(preset())}"#)]), cache: cache)
    let hub = FakeHub([reply(#"{"preset":null}"#)])
    let expired = ApiCredentials(endpoint: credentials.endpoint, token: "tok", expiresAt: Date(timeIntervalSince1970: 1))
    let outcome = await GridLayoutRead.read(credentials: expired, id: "grp_a", slot: "hub-a", cache: cache, http: hub)
    guard case .found(_, let live) = outcome else { return XCTFail("the cached grid") }
    XCTAssertFalse(live)
    XCTAssertTrue(hub.requests.isEmpty)
  }

  func testTheCacheIsPerServer() async throws {
    let cache = GridLayoutCache(directory: directory)
    _ = await read(FakeHub([reply(#"{"preset":\#(preset())}"#)]), slot: "hub-a", cache: cache)
    XCTAssertNil(cache.load(slot: "hub-b")["grp_a"])
    let other = await read(FakeHub([]), slot: "hub-b", cache: cache)
    guard case .unreadable = other else { return XCTFail("another server never reads the first one's grid") }
  }

  func testDroppedCellsAreLoggedWithCountsOnly() async throws {
    let store = PushKitLogStore(directory: directory.appendingPathComponent("log"), maxEntries: 50, flushInterval: 60)
    let log = PushKitLog(subsystem: "test", source: "test", store: store)
    let record = #"{"id":"grp_a","name":"Secret Name","family":"large","density":"extended","cells":[{"slot":0,"span":1,"deviceId":101},{"slot":99,"span":1,"deviceId":102}],"version":1,"updatedAt":1}"#
    _ = await read(FakeHub([reply(#"{"preset":\#(record)}"#)]), cache: GridLayoutCache(directory: directory), log: log)
    store.flush()
    let lines = store.readLogs(source: "test")
    XCTAssertEqual(lines.map(\.message), ["grid layout cells dropped"])
    XCTAssertEqual(lines.first?.metadata?["dropped"], "1")
    XCTAssertFalse(String(describing: lines).contains("Secret Name"))
  }

  /// A configuration's lookup (planning#1443) is asked before every timeline: the cached grids answer when they hold every
  /// picked id, and only a grid they do not hold reads the hub's list. A cache of another server holds nothing.
  func testALookupAnswersFromTheCacheAndReadsTheHubOnlyForAGridItDoesNotHold() async throws {
    let cache = GridLayoutCache(directory: directory)
    _ = await read(FakeHub([reply(#"{"preset":\#(preset())}"#)]), cache: cache)
    let hub = FakeHub([reply(#"{"presets":[\#(preset("grp_a", name: "Renamed")),\#(preset("grp_b", name: "Bath"))]}"#)])
    let held = await GridLayoutRead.lookup(ids: ["grp_a"], credentials: credentials, slot: "hub-a", cache: cache, http: hub)
    XCTAssertEqual(held["grp_a"]?.name, "Kitchen")
    XCTAssertTrue(hub.requests.isEmpty, "the cache holds the pick: the hub is not asked")
    let other = FakeHub([reply(#"{"presets":[]}"#)])
    let foreign = await GridLayoutRead.lookup(ids: ["grp_a"], credentials: credentials, slot: "hub-b", cache: cache, http: other)
    XCTAssertTrue(foreign.isEmpty, "hub-a's grid is not hub-b's")
    XCTAssertEqual(other.requests.count, 1)
    let listed = await GridLayoutRead.lookup(ids: ["grp_a", "grp_b"], credentials: credentials, slot: "hub-a", cache: cache, http: hub)
    XCTAssertEqual(listed["grp_b"]?.name, "Bath", "a pick the cache does not hold reads the hub's list")
    XCTAssertEqual(hub.requests.count, 1)
  }

  private let t0 = Date(timeIntervalSince1970: 1_000_000)

  func testAGridTheHubNoLongerListsIsAskedOnceNotOnEveryRedraw() async throws {
    let cache = GridLayoutCache(directory: directory)
    let gate = HubLookupGate()
    let list = reply(#"{"presets":[\#(preset("grp_b", name: "Bath"))]}"#)
    let hub = FakeHub([list, list, list])
    for seconds in [0.0, 5, HubLookup.missWindow - 1] {
      let found = await GridLayoutRead.lookup(
        ids: ["grp_gone"], credentials: credentials, slot: "hub-a", cache: cache, http: hub, gate: gate, now: t0.addingTimeInterval(seconds))
      XCTAssertNil(found["grp_gone"], "absent: the caller keeps the pick's id")
    }
    XCTAssertEqual(hub.requests.count, 1, "the hub said it lists no such grid")
    XCTAssertEqual(hub.requests.first?.timeoutInterval, HubLookup.bound)
    _ = await GridLayoutRead.lookup(
      ids: ["grp_gone"], credentials: credentials, slot: "hub-a", cache: cache, http: hub, gate: gate,
      now: t0.addingTimeInterval(HubLookup.missWindow + 1))
    XCTAssertEqual(hub.requests.count, 2, "but not forever")
  }

  func testAnUnansweredGridLookupIsLeftAloneForTheRetryWindow() async throws {
    let cache = GridLayoutCache(directory: directory)
    let gate = HubLookupGate()
    let hub = FakeHub([])
    for seconds in [0.0, 1, HubLookup.retryWindow - 1] {
      _ = await GridLayoutRead.lookup(
        ids: ["grp_a"], credentials: credentials, slot: "hub-a", cache: cache, http: hub, gate: gate, now: t0.addingTimeInterval(seconds))
    }
    XCTAssertEqual(hub.requests.count, 1)
    let back = FakeHub([reply(#"{"presets":[\#(preset())]}"#)])
    let found = await GridLayoutRead.lookup(
      ids: ["grp_a"], credentials: credentials, slot: "hub-a", cache: cache, http: back, gate: gate,
      now: t0.addingTimeInterval(HubLookup.retryWindow + 1))
    XCTAssertEqual(found["grp_a"]?.name, "Kitchen")
  }

  func testASlowHubDoesNotHoldAGridLookupPastTheBound() async throws {
    let hub = SlowHub()
    let gate = HubLookupGate()
    let started = Date()
    let found = await GridLayoutRead.lookup(
      ids: ["grp_a"], credentials: credentials, slot: "hub-a", cache: GridLayoutCache(directory: directory), http: hub, gate: gate, now: t0,
      bound: 0.05)
    XCTAssertTrue(found.isEmpty)
    XCTAssertLessThan(Date().timeIntervalSince(started), 1)
    XCTAssertTrue(gate.holds("grid:hub-a:grp_a", now: t0.addingTimeInterval(HubLookup.retryWindow - 1)))
  }

  func testTheListIsKeptAndFallsBackToTheLastOneOffline() async throws {
    let cache = GridLayoutCache(directory: directory)
    let live = await GridLayoutRead.list(
      credentials: credentials, slot: "hub-a", cache: cache,
      http: FakeHub([reply(#"{"presets":[\#(preset("grp_b", name: "Bath")),\#(preset("grp_a", name: "Attic"))]}"#)]))
    XCTAssertEqual(live.map(\.name), ["Bath", "Attic"], "the hub's order")
    let offline = await GridLayoutRead.list(credentials: credentials, slot: "hub-a", cache: cache, http: FakeHub([]))
    XCTAssertEqual(offline.map(\.name), ["Attic", "Bath"], "the last list, by name")
    let none = await GridLayoutRead.list(credentials: credentials, slot: "hub-b", cache: cache, http: FakeHub([]))
    XCTAssertTrue(none.isEmpty)
  }
}
