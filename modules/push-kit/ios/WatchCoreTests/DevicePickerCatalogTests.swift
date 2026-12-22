import CoreGraphics
import ImageIO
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
  var file: DevicePickerFile
  private(set) var saves = 0
  var stored: [DevicePickerEntry] { file.entries }
  init(_ stored: [DevicePickerEntry] = [], slot: String? = "hub-a") { file = DevicePickerFile(slot: slot, entries: stored) }
  func load() -> DevicePickerFile { file }
  func save(_ file: DevicePickerFile) {
    saves += 1
    self.file = file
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

  private func read(_ hub: FakeHub, credentials: ApiCredentials?, cache: MemoryCache, slot: String? = "hub-a") async -> [DevicePickerEntry] {
    await DevicePickerCatalog.entries(credentials: credentials, slot: slot, http: hub, cache: cache, log: log, languages: ["en"])
  }

  func testAListWrittenForOneHubIsNeverOfferedForAnother() async {
    let cache = MemoryCache()
    _ = await read(FakeHub([sections(devices: [4]), tiles([(4, "Kitchen")])]), credentials: credentials, cache: cache, slot: "hub-a")
    XCTAssertEqual(cache.file.slot, "hub-a", "the file is stamped with the slot it was read under")
    let other = await read(FakeHub([]), credentials: nil, cache: cache, slot: "hub-b")
    XCTAssertTrue(other.isEmpty, "read under B, written under A: nothing")
    XCTAssertEqual(lines().first { $0.message == "device picker cache other hub" }?.metadata?["reason"], "slot-mismatch")
    let same = await read(FakeHub([]), credentials: nil, cache: cache, slot: "hub-a")
    XCTAssertEqual(same.map(\.id), [4])
  }

  func testAnUnstampedCacheAndAnUnknownSlotOfferNothing() async {
    let cached = [DevicePickerEntry(id: 4, name: "Kitchen")]
    let unstamped = await read(FakeHub([]), credentials: nil, cache: MemoryCache(cached, slot: nil), slot: "hub-a")
    XCTAssertTrue(unstamped.isEmpty)
    let unknown = await read(FakeHub([]), credentials: nil, cache: MemoryCache(cached), slot: nil)
    XCTAssertTrue(unknown.isEmpty)
  }

  func testWhatTheHubAnswersReplacesTheCacheOfAnotherHub() async {
    let cache = MemoryCache([DevicePickerEntry(id: 9, name: "Front gate")], slot: "hub-a")
    _ = await read(FakeHub([sections(devices: [4]), tiles([(4, "Kitchen")])]), credentials: credentials, cache: cache, slot: "hub-b")
    XCTAssertEqual(cache.file.slot, "hub-b")
    XCTAssertEqual(cache.stored.map(\.id), [4])
  }

  func testPickedIdsKeepTheirNameFromTheHub() async {
    let hub = FakeHub([sections(devices: [4, 5]), tiles([(4, "Kitchen"), (5, "Living blind")])])
    let found = await DevicePickerCatalog.resolve(
      picked: ["hub-a:5"], credentials: credentials, slot: "hub-a", http: hub, cache: MemoryCache(), log: log, languages: ["en"])
    XCTAssertEqual(found, [DevicePick(slot: "hub-a", deviceId: 5): "Living blind"])
  }

  func testWithTheHubUnreadablePickedIdsResolveFromTheCacheOfTheSameHub() async {
    let cache = MemoryCache([DevicePickerEntry(id: 4, name: "Kitchen")], slot: "hub-a")
    let found = await DevicePickerCatalog.resolve(
      picked: ["hub-a:4"], credentials: credentials, slot: "hub-a", http: FakeHub([]), cache: cache, log: log, languages: ["en"])
    XCTAssertEqual(found[DevicePick(slot: "hub-a", deviceId: 4)], "Kitchen")
    XCTAssertEqual(cache.saves, 0, "an unreadable hub never rewrites the cache")
  }

  func testAPickNothingKnowsKeepsItsIdAndIsLogged() async {
    let found = await DevicePickerCatalog.resolve(
      picked: ["hub-a:4", "hub-b:7"], credentials: nil, slot: "hub-a", http: FakeHub([]), cache: MemoryCache([], slot: "hub-b"),
      log: log, languages: ["en"])
    XCTAssertEqual(found, [:], "no name is known for either; the caller keeps the ids")
    let line = lines().first { $0.message == "device picker picks unresolved" }
    XCTAssertEqual(line?.metadata?["count"], "2")
  }

  func testTheHubsDevicesAreOfferedByNameAndKeptForTheNextOffline() async {
    let hub = FakeHub([sections(devices: [4, 5]), tiles([(4, "Kitchen"), (5, "Living blind")])])
    let cache = MemoryCache()
    let entries = await read(hub, credentials: credentials, cache: cache)
    XCTAssertEqual(
      entries,
      [DevicePickerEntry(id: 4, name: "Kitchen", icon: "circle"), DevicePickerEntry(id: 5, name: "Living blind", icon: "circle")],
      "a tile with no icon key draws the neutral circle")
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

  // MARK: containers (planning#1419)

  private func withContainers(devices: [Int], containers: String) -> HTTPResponse {
    envelope(#"{"cameras":[],"devices":\#(devices),"locations":[],"containers":\#(containers)}"#)
  }

  func testAContainerListsItsChildrenNamedAfterItInSections() async {
    let hub = FakeHub([
      withContainers(devices: [1, 10], containers: #"[{"id":10,"primaryChildId":11,"childIds":[11,12]}]"#),
      tiles([(1, "Desk lamp"), (10, "Garden hub"), (11, "Valve"), (12, "Rain gauge")]),
    ])
    let found = await read(hub, credentials: credentials, cache: MemoryCache())
    XCTAssertEqual(found.map(\.name), ["Desk lamp", "Garden hub", "Garden hub › Valve", "Garden hub › Rain gauge"])
    XCTAssertEqual(found.map(\.containerId), [nil, nil, 10, 10])
    let groups = DevicePickerCatalog.groups(found)
    XCTAssertEqual(groups.map(\.title), [nil, "Garden hub"])
    XCTAssertEqual(groups[0].entries.map(\.id), [1])
    XCTAssertEqual(groups[1].entries.map(\.id), [10, 11, 12], "the container is a pick because it has a tile of its own")
  }

  func testAContainerWithNoTileIsNotAPickButItsChildrenAre() async {
    let hub = FakeHub([
      withContainers(devices: [10], containers: #"[{"id":10,"primaryChildId":null,"childIds":[11]}]"#),
      envelope(#"{"unchanged":false,"revision":"r","tiles":[null,\#(tile(11, "Valve"))]}"#),
    ])
    let found = await read(hub, credentials: credentials, cache: MemoryCache())
    XCTAssertEqual(found.map(\.id), [11])
    XCTAssertEqual(found.first?.name, "Valve")
  }

  func testTheSearchNameCarriesBothTheContainerAndTheChild() async {
    let hub = FakeHub([
      withContainers(devices: [10], containers: #"[{"id":10,"primaryChildId":null,"childIds":[11]}]"#),
      tiles([(10, "Garden hub"), (11, "Valve")]),
    ])
    let child = await read(hub, credentials: credentials, cache: MemoryCache()).first { $0.id == 11 }
    XCTAssertTrue(child?.name.localizedCaseInsensitiveContains("garden") == true)
    XCTAssertTrue(child?.name.localizedCaseInsensitiveContains("valve") == true)
  }

  func testACacheWrittenBeforeContainersStillDecodes() throws {
    let old = Data(#"{"slot":"hub-a","entries":[{"id":4,"name":"Kitchen"}]}"#.utf8)
    let file = try JSONDecoder().decode(DevicePickerFile.self, from: old)
    XCTAssertEqual(file.entries, [DevicePickerEntry(id: 4, name: "Kitchen")])
    XCTAssertNil(file.entries[0].containerId)
  }

  func testTheContainerIsRememberedInTheCache() async {
    let cache = MemoryCache()
    _ = await read(
      FakeHub([
        withContainers(devices: [10], containers: #"[{"id":10,"primaryChildId":null,"childIds":[11]}]"#),
        tiles([(10, "Garden hub"), (11, "Valve")]),
      ]), credentials: credentials, cache: cache)
    let cached = await read(FakeHub([]), credentials: nil, cache: cache)
    XCTAssertEqual(cached.last?.containerName, "Garden hub")
  }

  // MARK: container filter (planning#1419c)

  private var gardenAndDesk: [DevicePickerEntry] {
    [
      DevicePickerEntry(id: 1, name: "Desk lamp", icon: "lamp"),
      DevicePickerEntry(id: 10, name: "Garden hub", icon: "sprout"),
      DevicePickerEntry(id: 11, name: "Garden hub › Valve", containerId: 10, containerName: "Garden hub", icon: "valve"),
      DevicePickerEntry(id: 21, name: "Rain gauge", containerId: 20, containerName: "Weather"),
    ]
  }

  func testOnlyContainersWithChildrenAreOfferedWithTheirIcon() {
    let containers = DevicePickerCatalog.containers(gardenAndDesk)
    XCTAssertEqual(containers.map(\.id), [10, 20])
    XCTAssertEqual(containers.map(\.name), ["Garden hub", "Weather"])
    XCTAssertEqual(containers.map(\.icon), ["sprout", nil], "a container with no tile of its own has no icon")
    XCTAssertFalse(containers.contains { $0.id == 1 }, "a device with no children is not a container")
  }

  func testAContainerFilterOffersItsOwnEntryAndItsChildrenOnly() {
    let found = DevicePickerCatalog.entries(gardenAndDesk, in: 10)
    XCTAssertEqual(found.map(\.id), [10, 11])
  }

  func testAnEmptyFilterKeepsTheSectionedList() {
    let all = DevicePickerCatalog.entries(gardenAndDesk, in: nil)
    XCTAssertEqual(all, gardenAndDesk)
    XCTAssertEqual(DevicePickerCatalog.groups(all).map(\.title), [nil, "Garden hub", "Weather"])
  }

  func testAFilteredListIsOneSectionOfThatContainer() {
    let groups = DevicePickerCatalog.groups(DevicePickerCatalog.entries(gardenAndDesk, in: 10))
    XCTAssertEqual(groups.map(\.title), ["Garden hub"])
  }

  func testPicksOutsideTheFilterStillResolveByTheirName() async {
    let hub = FakeHub([sections(devices: [1, 4]), tiles([(1, "Desk lamp"), (4, "Kitchen")])])
    let found = await DevicePickerCatalog.resolve(
      picked: ["hub-a:1", "hub-a:4"], credentials: credentials, slot: "hub-a", http: hub, cache: MemoryCache(), log: log,
      languages: ["en"])
    XCTAssertEqual(found.count, 2, "resolving a pick never goes through the container filter")
  }

  func testAnUnknownPickOrContainerNamesItselfByItsDeviceId() {
    XCTAssertEqual(DevicePick.fallbackName(id: "hub-a:12"), "#12")
    XCTAssertEqual(DevicePick.fallbackName(id: "not-a-pick"), "not-a-pick")
  }

  // MARK: icons (planning#1419)

  func testAKnownKeyIsRasterisedAsPNGFromTheGeneratedCatalogue() throws {
    let data = try XCTUnwrap(DevicePickerIcon.png(key: "lightbulb", log: log))
    XCTAssertEqual(Array(data.prefix(4)), [0x89, 0x50, 0x4E, 0x47], "a PNG")
    let image = try XCTUnwrap(CGImageSourceCreateImageAtIndex(try XCTUnwrap(CGImageSourceCreateWithData(data as CFData, nil)), 0, nil))
    XCTAssertEqual(image.width, DevicePickerIcon.side)
    XCTAssertEqual(image.height, DevicePickerIcon.side)
    let pixels = try XCTUnwrap(image.dataProvider?.data as Data?)
    XCTAssertTrue(pixels.contains { $0 != 0 }, "the glyph is drawn, not an empty canvas")
  }

  func testAnUnknownKeyHasNoImageAndIsLogged() {
    XCTAssertNil(DevicePickerIcon.png(key: "no-such-icon", log: log))
    XCTAssertEqual(lines().first { $0.message == "device picker icon unknown" }?.metadata?["key"], "no-such-icon")
  }

  func testNoKeyHasNoImageAndStaysQuiet() {
    XCTAssertNil(DevicePickerIcon.png(key: nil, log: log))
    XCTAssertTrue(lines().isEmpty)
  }

  func testTheIconKeyComesFromTheTileAndIsCached() async {
    let cache = MemoryCache()
    let withIcon = envelope(#"{"unchanged":false,"revision":"r","tiles":[\#(tile(4, "Kitchen").replacingOccurrences(of: #""name":"#, with: #""icon":"lightbulb","name":"#))]}"#)
    let found = await read(FakeHub([sections(devices: [4]), withIcon]), credentials: credentials, cache: cache)
    XCTAssertEqual(found.first?.icon, "lightbulb", "the tile's catalogue key is on the entry")
    XCTAssertEqual(cache.stored.first?.icon, found.first?.icon)
  }

  func testACacheWithoutIconsDecodesWithNone() throws {
    let old = Data(#"{"slot":"hub-a","entries":[{"id":4,"name":"Kitchen","containerId":10}]}"#.utf8)
    let file = try JSONDecoder().decode(DevicePickerFile.self, from: old)
    XCTAssertNil(file.entries[0].icon)
  }

  /// The catalogue is stroke-only by contract (its generated header says so; Lucide draws closed shapes as stroked paths), so
  /// the picker icon strokes and never fills. A fill-based entry would draw as an outline here: this fails first.
  func testTheCatalogueIsStrokeOnlyByContract() throws {
    let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("Core/CatalogIcons.generated.swift")
    let source = try String(contentsOf: url, encoding: .utf8)
    XCTAssertTrue(source.contains("stroked 2 wide with round caps and joins"), "the stated contract")
    XCTAssertFalse(source.lowercased().contains("fill"), "no entry is meant to be filled")
    XCTAssertFalse(CatalogIcons.paths.isEmpty)
  }

  // MARK: Freshness and search (planning#1429)

  private let t0 = Date(timeIntervalSince1970: 1_000_000)

  private func cached(at: Date?, _ entries: [DevicePickerEntry] = [DevicePickerEntry(id: 4, name: "Kitchen")]) -> MemoryCache {
    let cache = MemoryCache(entries)
    cache.file.fetchedAt = at
    return cache
  }

  private func read(
    _ hub: FakeHub, cache: MemoryCache, policy: DevicePickerPolicy, memo: DevicePickerMemo? = nil, now: Date
  ) async -> DevicePickerResult {
    await DevicePickerCatalog.read(
      credentials: credentials, slot: "hub-a", http: hub, cache: cache, log: log, languages: ["en"], policy: policy, memo: memo, now: now)
  }

  func testAFreshCacheIsServedWithoutAskingTheHub() async {
    let hub = FakeHub([])
    let result = await read(hub, cache: cached(at: t0), policy: .refresh, now: t0.addingTimeInterval(30))
    XCTAssertEqual(result.entries.map(\.id), [4])
    XCTAssertEqual(result.origin, .fresh)
    XCTAssertTrue(hub.requests.isEmpty)
  }

  func testAStaleOrOldFormatCacheReadsTheHub() async {
    for written in [t0, nil] {
      let hub = FakeHub([sections(devices: [5]), tiles([(5, "Hall")])])
      let cache = cached(at: written)
      let result = await read(hub, cache: cache, policy: .refresh, now: t0.addingTimeInterval(61))
      XCTAssertEqual(result.entries.map(\.id), [5], "stamped past the window, or not stamped at all")
      XCTAssertEqual(result.origin, .hub)
      XCTAssertEqual(hub.requests.count, 2)
      XCTAssertEqual(cache.file.fetchedAt, t0.addingTimeInterval(61), "the hub's list is stamped")
    }
  }

  func testAStaleCacheIsStillTheFallbackWhenTheHubFails() async {
    let result = await read(FakeHub([]), cache: cached(at: t0), policy: .refresh, now: t0.addingTimeInterval(600))
    XCTAssertEqual(result.entries.map(\.id), [4])
    XCTAssertEqual(result.origin, .cache)
  }

  func testASearchWithAMemoNeverReadsTheHub() async {
    let memo = DevicePickerMemo()
    let hub = FakeHub([sections(devices: [5]), tiles([(5, "Hall")])])
    let opened = await read(hub, cache: cached(at: nil), policy: .refresh, memo: memo, now: t0)
    XCTAssertEqual(opened.origin, .hub)
    let requests = hub.requests.count
    for _ in 0..<3 {
      let typed = await read(hub, cache: cached(at: nil, []), policy: .search, memo: memo, now: t0.addingTimeInterval(3_600))
      XCTAssertEqual(typed.entries.map(\.id), [5], "the memo answers, however old, even over an empty file")
      XCTAssertEqual(typed.origin, .cache)
    }
    XCTAssertEqual(hub.requests.count, requests)
  }

  func testASearchWithoutAMemoUsesTheCacheFileAndOnlyThenTheHub() async {
    let memo = DevicePickerMemo()
    let hub = FakeHub([sections(devices: [5]), tiles([(5, "Hall")])])
    let fromFile = await read(hub, cache: cached(at: nil), policy: .search, memo: memo, now: t0)
    XCTAssertEqual(fromFile.entries.map(\.id), [4])
    XCTAssertTrue(hub.requests.isEmpty, "an old-format file still serves a search")
    let nothing = await read(hub, cache: cached(at: nil, []), policy: .search, memo: DevicePickerMemo(), now: t0)
    XCTAssertEqual(nothing.entries.map(\.id), [5], "no list anywhere: the hub is read")
    XCTAssertEqual(nothing.origin, .hub)
  }

  /// The memo is keyed per slot: a list read for one hub is never the answer for another, and each keeps its own.
  func testTheMemoServesEachSlotItsOwnListAndNeverAnothers() async {
    let memo = DevicePickerMemo()
    let hubA = FakeHub([sections(devices: [5]), tiles([(5, "Hall")])])
    _ = await read(hubA, cache: cached(at: nil), policy: .refresh, memo: memo, now: t0)
    let hubB = FakeHub([sections(devices: [7]), tiles([(7, "Room 2")])])
    let other = await DevicePickerCatalog.read(
      credentials: credentials, slot: "hub-b", http: hubB, cache: MemoryCache([], slot: "hub-b"), log: log, languages: ["en"],
      policy: .search, memo: memo, now: t0)
    XCTAssertEqual(other.entries.map(\.id), [7], "hub-a's memo does not answer a search under hub-b")
    XCTAssertEqual(other.origin, .hub)
    let again = await DevicePickerCatalog.read(
      credentials: credentials, slot: "hub-b", http: FakeHub([]), cache: MemoryCache([], slot: "hub-b"), log: log, languages: ["en"],
      policy: .search, memo: memo, now: t0)
    XCTAssertEqual(again.entries.map(\.id), [7], "and hub-b is then remembered under its own slot")
    let back = await read(FakeHub([]), cache: cached(at: nil, []), policy: .search, memo: memo, now: t0)
    XCTAssertEqual(back.entries.map(\.id), [5], "hub-a's own list is still there")
  }

  func testAnOldFileWithoutATimestampDecodes() throws {
    let file = try JSONDecoder().decode(DevicePickerFile.self, from: Data(#"{"slot":"hub-a","entries":[{"id":4,"name":"Kitchen"}]}"#.utf8))
    XCTAssertNil(file.fetchedAt)
    XCTAssertEqual(file.entries.map(\.id), [4])
  }
}
