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

private final class MemoryCache: DevicePickerCache, @unchecked Sendable {
  var stored: [DevicePickerEntry]
  private(set) var saves = 0
  init(_ stored: [DevicePickerEntry] = []) { self.stored = stored }
  func load() -> [DevicePickerEntry] { stored }
  func save(_ entries: [DevicePickerEntry]) {
    saves += 1
    stored = entries
  }
}

private func envelope(_ json: String) -> HTTPResponse {
  HTTPResponse(status: 200, body: Data(#"{"result":{"data":{"json":\#(json)}}}"#.utf8))
}

private func sections(cameras: [Int] = [], devices: [Int]) -> HTTPResponse {
  envelope(#"{"cameras":\#(cameras),"devices":\#(devices),"locations":[]}"#)
}

private func tile(_ id: Int, _ name: String) -> String {
  #"{"v":1,"ref":{"kind":"device","deviceId":\#(id)},"authority":\#(id),"kind":"switch","state":"off","animation":"none","name":"\#(name)","tone":"muted","stateText":{"key":"s","params":{},"text":"Off"},"value":null,"guarded":false,"primary":null,"primaryGated":false}"#
}

private func tiles(_ list: [(Int, String)]) -> HTTPResponse {
  envelope(#"{"unchanged":false,"revision":"r","tiles":[\#(list.map { tile($0.0, $0.1) }.joined(separator: ","))]}"#)
}

final class DevicePickerCatalogTests: XCTestCase {
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "tok")
  private var store: PushKitLogStore!
  private var log: PushKitLog!

  override func setUp() {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("picker-\(UUID().uuidString)", isDirectory: true)
    store = PushKitLogStore(directory: dir, maxEntries: 50, flushInterval: 60)
    log = PushKitLog(subsystem: "test", source: "test", store: store)
  }

  private func lines() -> [PushKitLogEntry] {
    store.flush()
    return store.readLogs(source: "test")
  }

  private func read(_ hub: FakeHub, credentials: ApiCredentials?, cache: MemoryCache) async -> [DevicePickerEntry] {
    await DevicePickerCatalog.entries(credentials: credentials, http: hub, cache: cache, log: log, languages: ["en"])
  }

  func testTheHubsDevicesAreOfferedByNameAndKeptForTheNextOffline() async {
    let hub = FakeHub([sections(devices: [4, 5]), tiles([(4, "Kitchen"), (5, "Living blind")])])
    let cache = MemoryCache()
    let entries = await read(hub, credentials: credentials, cache: cache)
    XCTAssertEqual(entries, [DevicePickerEntry(id: 4, name: "Kitchen"), DevicePickerEntry(id: 5, name: "Living blind")])
    XCTAssertEqual(cache.stored, entries)
  }

  func testACameraIsNotOfferedAsADeviceAndNeverAskedFor() async {
    let hub = FakeHub([sections(cameras: [1], devices: [4]), tiles([(4, "Kitchen")])])
    let entries = await read(hub, credentials: credentials, cache: MemoryCache())
    XCTAssertEqual(entries.map(\.id), [4])
    let asked = hub.requests.last?.url?.absoluteString ?? ""
    XCTAssertTrue(asked.contains("4"), "the tiles are asked for the devices")
    XCTAssertFalse(asked.contains("%5B1") || asked.contains("[1"), "never for the camera")
  }

  func testNoCredentialFallsBackToTheCacheAndSaysWhy() async {
    let cached = [DevicePickerEntry(id: 4, name: "Kitchen")]
    let hub = FakeHub([])
    let entries = await read(hub, credentials: nil, cache: MemoryCache(cached))
    XCTAssertEqual(entries, cached)
    XCTAssertTrue(hub.requests.isEmpty)
    XCTAssertEqual(lines().first { $0.message == "device picker hub not read" }?.metadata?["reason"], "no-credential")
  }

  func testAnUnavailableHubFallsBackToTheCacheAndSaysWhy() async {
    let cached = [DevicePickerEntry(id: 4, name: "Kitchen")]
    let entries = await read(FakeHub([]), credentials: credentials, cache: MemoryCache(cached))
    XCTAssertEqual(entries, cached)
    XCTAssertEqual(lines().first { $0.message == "device picker hub not read" }?.metadata?["reason"], "sections-unavailable")
  }

  func testARefusedCredentialSaysSoAndKeepsTheCache() async {
    let cached = [DevicePickerEntry(id: 4, name: "Kitchen")]
    let hub = FakeHub([HTTPResponse(status: 401, body: Data())])
    let entries = await read(hub, credentials: credentials, cache: MemoryCache(cached))
    XCTAssertEqual(entries, cached)
    XCTAssertEqual(lines().first { $0.message == "device picker hub not read" }?.metadata?["reason"], "sections-unauthorized")
  }

  func testTilesThatCannotBeReadFallBackToTheCacheAndKeepIt() async {
    let cached = [DevicePickerEntry(id: 4, name: "Kitchen")]
    let cache = MemoryCache(cached)
    let hub = FakeHub([sections(devices: [4, 5])])
    let entries = await read(hub, credentials: credentials, cache: cache)
    XCTAssertEqual(entries, cached)
    XCTAssertEqual(cache.saves, 0, "a failed read never overwrites what was known")
    XCTAssertEqual(lines().first { $0.message == "device picker hub not read" }?.metadata?["reason"], "tiles-unavailable")
  }

  func testAHubWithNoDevicesAnswersEmptyAndSaysSo() async {
    let cache = MemoryCache([DevicePickerEntry(id: 4, name: "Kitchen")])
    let entries = await read(FakeHub([sections(devices: [])]), credentials: credentials, cache: cache)
    XCTAssertTrue(entries.isEmpty, "the hub answered: nothing, not the stale list")
    XCTAssertTrue(cache.stored.isEmpty)
    XCTAssertEqual(lines().first { $0.message == "device picker hub has no devices" }?.level, "info")
  }

  func testNothingKnownAnywhereIsEmptyAndLogged() async {
    let entries = await read(FakeHub([]), credentials: nil, cache: MemoryCache())
    XCTAssertTrue(entries.isEmpty)
    XCTAssertNotNil(lines().first { $0.message == "device picker empty" })
  }

  func testNoLineCarriesADeviceName() async {
    _ = await read(FakeHub([sections(devices: [4]), tiles([(4, "Hall thermostat")])]), credentials: credentials, cache: MemoryCache())
    _ = await read(FakeHub([]), credentials: credentials, cache: MemoryCache([DevicePickerEntry(id: 4, name: "Hall thermostat")]))
    XCTAssertFalse(lines().contains { $0.message.contains("Hall") || ($0.metadata ?? [:]).values.contains { $0.contains("Hall") } })
  }
}
