import XCTest

@testable import PushKitCore
@testable import WatchCore

/// A hub that answers by what is asked, not by turn: `listSections` with the ids it holds, `getTiles` with a tile for each
/// id it names and `null` for the others. It counts the requests in flight, and can hold one batch back or fail it.
private final class RoutedHub: HTTPSending, @unchecked Sendable {
  private let lock = NSLock()
  private var seen: [URLRequest] = []
  private var flying = 0
  private var peak = 0
  private let names: [Int: String]
  private let listed: [Int]
  private let containers: String
  /// The batch whose first id is this one fails (a transport error).
  var failingBatch: Int?
  /// The batch whose first id is this one answers last.
  var slowBatch: Int?
  /// Every `getTiles` takes this long (it stops when cancelled).
  var tilesDelay: UInt64?
  /// Every `getTiles` is refused.
  var refusesTiles = false

  init(names: [Int: String], listed: [Int]? = nil, containers: String = "[]") {
    self.names = names
    self.listed = listed ?? names.keys.sorted()
    self.containers = containers
  }

  var requests: [URLRequest] { lock.withLock { seen } }
  var maxInFlight: Int { lock.withLock { peak } }

  /// The `deviceIds` of each `getTiles` asked, in the order asked.
  var askedIds: [[Int]] { requests.compactMap(Self.deviceIds) }

  static func deviceIds(_ request: URLRequest) -> [Int]? {
    guard let url = request.url, url.path.hasSuffix("deviceTiles.getTiles"),
      let input = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "input" })?.value,
      let json = try? JSONSerialization.jsonObject(with: Data(input.utf8)) as? [String: Any],
      let inner = json["json"] as? [String: Any]
    else { return nil }
    return inner["deviceIds"] as? [Int]
  }

  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }

  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    lock.withLock {
      seen.append(request)
      flying += 1
      peak = max(peak, flying)
    }
    defer { lock.withLock { flying -= 1 } }
    guard let ids = Self.deviceIds(request) else {
      return envelope(#"{"cameras":[],"devices":\#(listed),"locations":[],"containers":\#(containers)}"#)
    }
    // Long enough for the batches of one wave to overlap, so the peak says how many were asked at once.
    try await Task.sleep(nanoseconds: tilesDelay ?? (ids.first == slowBatch ? 120_000_000 : 20_000_000))
    if refusesTiles { return HTTPResponse(status: 401, body: Data()) }
    if ids.first == failingBatch { throw URLError(.timedOut) }
    let tiles = ids.map { id in names[id].map { tile(id, $0) } ?? "null" }.joined(separator: ",")
    return envelope(#"{"unchanged":false,"revision":"r","tiles":[\#(tiles)]}"#)
  }
}

private final class MemoryCache: DevicePickerCache, @unchecked Sendable {
  var file: DevicePickerFile
  private(set) var saves = 0
  init(_ stored: [DevicePickerEntry] = [], slot: String? = "hub-a", fetchedAt: Date? = nil) {
    file = DevicePickerFile(slot: slot, entries: stored, fetchedAt: fetchedAt)
  }
  func load() -> DevicePickerFile { file }
  func save(_ file: DevicePickerFile) {
    saves += 1
    self.file = file
  }
}

private func envelope(_ json: String) -> HTTPResponse {
  HTTPResponse(status: 200, body: Data(#"{"result":{"data":{"json":\#(json)}}}"#.utf8))
}

private func tile(_ id: Int, _ name: String) -> String {
  #"{"v":1,"ref":{"kind":"device","deviceId":\#(id)},"authority":\#(id),"kind":"switch","state":"off","animation":"none","icon":"lightbulb","name":"\#(name)","tone":"muted","stateText":{"key":"s","params":{},"text":"Off"},"value":null,"guarded":false,"primary":null,"primaryGated":false}"#
}

/// Naming the picks of a configuration (planning#1443). WidgetKit asks for it before every timeline, so it never does the
/// full read of the hub: the list already held answers whatever its age, and only the picks it does not name are asked
/// of the hub, once, in one bounded request.
final class DevicePickLookupTests: XCTestCase {
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "tok")
  private let t0 = Date(timeIntervalSince1970: 1_000_000)
  private var store: PushKitLogStore!
  private var log: PushKitLog!

  override func setUp() {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("lookup-\(UUID().uuidString)", isDirectory: true)
    store = PushKitLogStore(directory: dir, maxEntries: 50, flushInterval: 60)
    log = PushKitLog(subsystem: "test", source: "test", store: store)
  }

  private func lines(_ message: String) -> [PushKitLogEntry] {
    store.flush()
    return store.readLogs(source: "test").filter { $0.message == message }
  }

  private func kitchen(at: Date?) -> MemoryCache { MemoryCache([DevicePickerEntry(id: 101, name: "Kitchen")], fetchedAt: at) }

  private func resolve(
    _ picked: [String], hub: RoutedHub, cache: MemoryCache, credentials: ApiCredentials? = nil, noCredential: Bool = false,
    slot: String? = "hub-a", memo: DevicePickerMemo? = nil, now: Date? = nil, bound: TimeInterval = DevicePickerCatalog.lookupTimeout
  ) async -> [DevicePick: String] {
    await DevicePickerCatalog.resolve(
      picked: picked, credentials: noCredential ? nil : (credentials ?? self.credentials), slot: slot, http: hub, cache: cache,
      log: log, languages: ["en"], memo: memo, now: now ?? t0.addingTimeInterval(3_600), bound: bound)
  }

  private func pick(_ id: Int, slot: String = "hub-a") -> DevicePick { DevicePick(slot: slot, deviceId: id) }

  // MARK: the held list answers

  func testAStaleHeldListNamesItsPicksWithoutAskingTheHub() async {
    for written in [t0, nil] {
      let hub = RoutedHub(names: [101: "Renamed"])
      let cache = kitchen(at: written)
      let found = await resolve(["hub-a:101"], hub: hub, cache: cache)
      XCTAssertEqual(found, [pick(101): "Kitchen"], "an hour old, or never stamped: still the answer")
      XCTAssertTrue(hub.requests.isEmpty, "naming a pick never reads the hub's whole list")
      XCTAssertEqual(cache.saves, 0)
    }
  }

  func testTheMemoAnswersBeforeTheFile() async {
    let memo = DevicePickerMemo()
    let hub = RoutedHub(names: [:])
    _ = await resolve(["hub-a:101"], hub: hub, cache: kitchen(at: nil), memo: memo)
    let again = await resolve(["hub-a:101"], hub: hub, cache: MemoryCache(), memo: memo)
    XCTAssertEqual(again, [pick(101): "Kitchen"], "the list read from the file is remembered by the process")
    XCTAssertTrue(hub.requests.isEmpty)
  }

  // MARK: a pick the held list does not name

  func testAnUnnamedPickIsAskedOnceAndAlone() async {
    let hub = RoutedHub(names: [101: "Kitchen", 102: "Hall", 103: "Porch"])
    let found = await resolve(["hub-a:101", "hub-a:102"], hub: hub, cache: kitchen(at: t0))
    XCTAssertEqual(found, [pick(101): "Kitchen", pick(102): "Hall"])
    XCTAssertEqual(hub.requests.count, 1, "one request, and no listSections")
    XCTAssertEqual(hub.askedIds, [[102]], "only the pick the held list does not name")
    XCTAssertEqual(hub.requests.first?.timeoutInterval, DevicePickerCatalog.lookupTimeout)
    XCTAssertLessThanOrEqual(DevicePickerCatalog.lookupTimeout, 3)
  }

  func testWithNoHeldListEveryPickIsAskedInOneRequest() async {
    let hub = RoutedHub(names: [101: "Kitchen", 102: "Hall"])
    let found = await resolve(["hub-a:102", "hub-a:101", "hub-a:102"], hub: hub, cache: MemoryCache())
    XCTAssertEqual(found, [pick(101): "Kitchen", pick(102): "Hall"])
    XCTAssertEqual(hub.askedIds, [[102, 101]], "in the order picked, a repeat asked once")
  }

  func testAPickTheHubDoesNotNameKeepsItsId() async {
    let hub = RoutedHub(names: [:])
    let found = await resolve(["hub-a:102"], hub: hub, cache: kitchen(at: t0))
    XCTAssertEqual(found, [:], "absent: the caller shows the id")
    XCTAssertEqual(hub.askedIds, [[102]])
  }

  func testMoreUnnamedPicksThanOneBatchAreStillOneRequest() async {
    let ids = Array(101..<(101 + WatchTilesWire.batchLimit + 6))
    let hub = RoutedHub(names: Dictionary(uniqueKeysWithValues: ids.map { ($0, "Device \($0)") }))
    let found = await resolve(ids.map { "hub-a:\($0)" }, hub: hub, cache: MemoryCache())
    XCTAssertEqual(hub.requests.count, 1)
    XCTAssertEqual(found.count, WatchTilesWire.batchLimit, "the rest keep their id until the picker lists them")
  }

  func testWithoutACredentialNothingIsAsked() async {
    let hub = RoutedHub(names: [102: "Hall"])
    let found = await resolve(["hub-a:101", "hub-a:102"], hub: hub, cache: kitchen(at: t0), noCredential: true)
    XCTAssertEqual(found, [pick(101): "Kitchen"])
    XCTAssertTrue(hub.requests.isEmpty)
  }

  func testAnUnansweredLookupKeepsTheIdAndTheHeldNames() async {
    let hub = RoutedHub(names: [102: "Hall"])
    hub.failingBatch = 102
    let found = await resolve(["hub-a:101", "hub-a:102"], hub: hub, cache: kitchen(at: t0))
    XCTAssertEqual(found, [pick(101): "Kitchen"])
  }

  // MARK: the bound, a refusal, the credential

  func testASlowHubIsAnsweredAtTheBoundAndLeftAloneForTheRetryWindow() async {
    let memo = DevicePickerMemo()
    let hub = RoutedHub(names: [102: "Hall"])
    hub.tilesDelay = 5_000_000_000
    let cache = kitchen(at: t0)
    let started = Date()
    let found = await resolve(["hub-a:101", "hub-a:102"], hub: hub, cache: cache, memo: memo, now: t0, bound: 0.05)
    XCTAssertLessThan(Date().timeIntervalSince(started), 1, "the timeline does not wait for the hub past the bound")
    XCTAssertEqual(found, [pick(101): "Kitchen"], "the unanswered pick keeps its id, the held one its name")
    hub.tilesDelay = nil
    _ = await resolve(["hub-a:102"], hub: hub, cache: cache, memo: memo, now: t0.addingTimeInterval(DevicePickerCatalog.retryWindow - 1), bound: 0.05)
    XCTAssertEqual(hub.requests.count, 1, "remembered as unanswered")
    let later = await resolve(["hub-a:102"], hub: hub, cache: cache, memo: memo, now: t0.addingTimeInterval(DevicePickerCatalog.retryWindow + 1))
    XCTAssertEqual(later, [pick(102): "Hall"])
  }

  func testARefusedLookupKeepsTheIdAndIsNotRepeatedOnEveryRedraw() async {
    let memo = DevicePickerMemo()
    let hub = RoutedHub(names: [102: "Hall"])
    hub.refusesTiles = true
    for seconds in [0.0, 1] {
      let found = await resolve(["hub-a:102"], hub: hub, cache: kitchen(at: t0), memo: memo, now: t0.addingTimeInterval(seconds))
      XCTAssertEqual(found, [:])
    }
    XCTAssertEqual(hub.requests.count, 1)
  }

  func testARefusedTileBatchFailsTheFullReadAndSaysSo() async {
    let hub = RoutedHub(names: [101: "Kitchen"])
    hub.refusesTiles = true
    let cache = kitchen(at: nil)
    let result = await DevicePickerCatalog.read(
      credentials: credentials, slot: "hub-a", http: hub, cache: cache, log: log, languages: ["en"], policy: .refresh, now: t0)
    XCTAssertEqual(result.origin, .cache)
    XCTAssertEqual(cache.saves, 0)
    XCTAssertEqual(lines("device picker hub not read").first?.metadata?["reason"], "tiles-unauthorized")
  }

  func testTheCredentialsLifeIsJudgedAtTheLookupsOwnTime() async {
    let expiring = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "tok", expiresAt: t0.addingTimeInterval(10))
    let hub = RoutedHub(names: [102: "Hall"])
    let late = await resolve(["hub-a:102"], hub: hub, cache: kitchen(at: t0), credentials: expiring, now: t0.addingTimeInterval(20))
    XCTAssertEqual(late, [:])
    XCTAssertTrue(hub.requests.isEmpty, "expired at the time of the lookup: nothing is asked")
    let early = await resolve(["hub-a:102"], hub: hub, cache: kitchen(at: t0), credentials: expiring, now: t0)
    XCTAssertEqual(early, [pick(102): "Hall"], "and a credential still alive then is used")
  }

  func testWithAnExpiredOrMissingCredentialTheHeldListStillNamesDevicesAndContainers() async {
    let expired = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "tok", expiresAt: t0)
    let entries = [
      DevicePickerEntry(id: 110, name: "Garden hub", icon: "sprout"),
      DevicePickerEntry(id: 111, name: "Garden hub › Valve", containerId: 110, containerName: "Garden hub"),
    ]
    for credentials in [expired, nil] {
      let hub = RoutedHub(names: [:])
      let now = t0.addingTimeInterval(3_600)
      let devices = await DevicePickerCatalog.resolve(
        picked: ["hub-a:111", "hub-a:999"], credentials: credentials, slot: "hub-a", http: hub, cache: MemoryCache(entries, fetchedAt: t0),
        log: log, languages: ["en"], now: now)
      XCTAssertEqual(devices, [pick(111): "Garden hub › Valve"], "the pick's own slot reads the list; the credential only asks")
      let containers = await DevicePickerCatalog.resolveContainers(
        picked: ["hub-a:110"], credentials: credentials, slot: "hub-a", http: hub, cache: MemoryCache(entries, fetchedAt: t0), log: log,
        languages: ["en"], now: now)
      XCTAssertEqual(containers[pick(110)]?.name, "Garden hub")
      let other = await DevicePickerCatalog.resolveContainers(
        picked: ["hub-a:110"], credentials: credentials, slot: "hub-a", http: hub, cache: MemoryCache(entries, slot: "hub-b", fetchedAt: t0),
        log: log, languages: ["en"], now: now)
      XCTAssertEqual(other, [:], "another hub's list still names nothing")
      XCTAssertTrue(hub.requests.isEmpty)
    }
  }

  func testOnlyThePicksOwnHubsCredentialMayAsk() {
    XCTAssertEqual(DevicePickerCatalog.askingCredentials(credentials, heldFor: "hub-a", pickSlot: "hub-a"), credentials)
    XCTAssertNil(DevicePickerCatalog.askingCredentials(credentials, heldFor: "hub-b", pickSlot: "hub-a"), "never another hub's")
    XCTAssertNil(DevicePickerCatalog.askingCredentials(nil, heldFor: nil, pickSlot: "hub-a"))
  }

  // MARK: another hub's list

  func testAListOfAnotherSlotNeverNamesAPick() async {
    let other = MemoryCache([DevicePickerEntry(id: 101, name: "Other hub's lamp")], slot: "hub-b", fetchedAt: t0)
    let before = other.file
    let hub = RoutedHub(names: [:])
    let found = await resolve(["hub-a:101"], hub: hub, cache: other)
    XCTAssertEqual(found, [:], "the file was written under hub-b: it says nothing about hub-a's 101")
    XCTAssertEqual(hub.askedIds, [[101]], "so the pick is asked of its own hub")
    XCTAssertEqual(other.file, before, "and the other hub's list is left alone")
    let offline = await resolve(["hub-a:101"], hub: RoutedHub(names: [:]), cache: other, noCredential: true)
    XCTAssertEqual(offline, [:])
  }

  func testAMemoOfAnotherSlotNeverNamesAPick() async {
    let memo = DevicePickerMemo()
    _ = await resolve(["hub-b:101"], hub: RoutedHub(names: [:]), cache: MemoryCache([DevicePickerEntry(id: 101, name: "Other hub's lamp")], slot: "hub-b"), slot: "hub-b", memo: memo)
    let found = await resolve(["hub-a:101"], hub: RoutedHub(names: [:]), cache: MemoryCache(), memo: memo)
    XCTAssertEqual(found, [:])
  }

  func testAPickOfAnotherSlotIsNeitherNamedNorAsked() async {
    let hub = RoutedHub(names: [101: "Kitchen"])
    let found = await resolve(["hub-b:101", "not-a-pick"], hub: hub, cache: kitchen(at: t0))
    XCTAssertEqual(found, [:])
    XCTAssertTrue(hub.requests.isEmpty, "a device id means nothing on another hub")
  }

  // MARK: a partial answer is not the list

  func testAPartialAnswerNeverReplacesTheCacheNorStampsIt() async {
    let memo = DevicePickerMemo()
    let cache = kitchen(at: t0)
    let before = cache.file
    let now = t0.addingTimeInterval(3_600)
    let hub = RoutedHub(names: [101: "Kitchen", 102: "Hall"])
    let found = await resolve(["hub-a:102"], hub: hub, cache: cache, memo: memo, now: now)
    XCTAssertEqual(found, [pick(102): "Hall"])
    XCTAssertEqual(cache.saves, 0, "one tile is not the hub's list")
    XCTAssertEqual(cache.file, before, "same entries, same stamp")
    let searched = await DevicePickerCatalog.read(
      credentials: credentials, slot: "hub-a", http: RoutedHub(names: [:]), cache: cache, log: log, languages: ["en"], policy: .search,
      memo: memo, now: now)
    XCTAssertEqual(searched.entries.map(\.id), [101], "the search still filters the list, without the looked-up pick")
    let opened = await DevicePickerCatalog.read(
      credentials: credentials, slot: "hub-a", http: hub, cache: cache, log: log, languages: ["en"], policy: .refresh, memo: memo, now: now)
    XCTAssertEqual(opened.origin, .hub, "a lookup does not make the list fresh: opening the picker reads the hub")
    XCTAssertEqual(opened.entries.map(\.id), [101, 102])
  }

  func testThePickersRefreshStillReadsTheHubOverAStaleList() async {
    let hub = RoutedHub(names: [101: "Kitchen", 102: "Hall"])
    let cache = kitchen(at: t0)
    let result = await DevicePickerCatalog.read(
      credentials: credentials, slot: "hub-a", http: hub, cache: cache, log: log, languages: ["en"], policy: .refresh,
      now: t0.addingTimeInterval(3_600))
    XCTAssertEqual(result.origin, .hub)
    XCTAssertEqual(hub.requests.count, 2, "listSections, then the tiles")
    XCTAssertEqual(cache.file.entries.map(\.id), [101, 102])
    XCTAssertEqual(cache.file.fetchedAt, t0.addingTimeInterval(3_600))
  }

  // MARK: remembering what was asked

  func testAMissIsNotAskedAgainOnEveryRedrawUntilItExpires() async {
    let memo = DevicePickerMemo()
    let hub = RoutedHub(names: [:])
    let cache = kitchen(at: t0)
    for seconds in [0.0, 5, DevicePickerCatalog.missWindow - 1] {
      let found = await resolve(["hub-a:102"], hub: hub, cache: cache, memo: memo, now: t0.addingTimeInterval(seconds))
      XCTAssertEqual(found, [:])
    }
    XCTAssertEqual(hub.requests.count, 1, "the hub said it names no such device: it is not asked on every redraw")
    _ = await resolve(["hub-a:102"], hub: hub, cache: cache, memo: memo, now: t0.addingTimeInterval(DevicePickerCatalog.missWindow + 1))
    XCTAssertEqual(hub.requests.count, 2, "but not forever")
  }

  func testANameTheHubGaveIsKeptByTheProcess() async {
    let memo = DevicePickerMemo()
    let hub = RoutedHub(names: [102: "Hall"])
    for seconds in [0.0, 30] {
      let found = await resolve(["hub-a:102"], hub: hub, cache: kitchen(at: t0), memo: memo, now: t0.addingTimeInterval(seconds))
      XCTAssertEqual(found, [pick(102): "Hall"])
    }
    XCTAssertEqual(hub.requests.count, 1)
  }

  func testAnUnansweredLookupIsRetriedSoonerThanAMiss() async {
    let memo = DevicePickerMemo()
    let hub = RoutedHub(names: [102: "Hall"])
    hub.failingBatch = 102
    let cache = kitchen(at: t0)
    _ = await resolve(["hub-a:102"], hub: hub, cache: cache, memo: memo, now: t0)
    _ = await resolve(["hub-a:102"], hub: hub, cache: cache, memo: memo, now: t0.addingTimeInterval(1))
    XCTAssertEqual(hub.requests.count, 1, "an unreachable hub is not waited for on every redraw")
    hub.failingBatch = nil
    let later = await resolve(["hub-a:102"], hub: hub, cache: cache, memo: memo, now: t0.addingTimeInterval(DevicePickerCatalog.retryWindow + 1))
    XCTAssertEqual(later, [pick(102): "Hall"])
    XCTAssertLessThan(DevicePickerCatalog.retryWindow, DevicePickerCatalog.missWindow)
  }

  func testAPickTheListComesToNameIsNamedByTheList() async {
    let memo = DevicePickerMemo()
    let hub = RoutedHub(names: [:])
    _ = await resolve(["hub-a:102"], hub: hub, cache: kitchen(at: nil), memo: memo, now: t0)
    let listing = RoutedHub(names: [101: "Kitchen", 102: "Hall"])
    _ = await DevicePickerCatalog.read(
      credentials: credentials, slot: "hub-a", http: listing, cache: MemoryCache(), log: log, languages: ["en"], policy: .refresh,
      memo: memo, now: t0.addingTimeInterval(1))
    let found = await resolve(["hub-a:102"], hub: hub, cache: MemoryCache(), memo: memo, now: t0.addingTimeInterval(2))
    XCTAssertEqual(found, [pick(102): "Hall"], "a remembered miss never hides what the full list says")
  }

  // MARK: a container's child

  private let garden = #"[{"id":110,"primaryChildId":111,"childIds":[111]}]"#

  func testAHeldChildKeepsItsContainersNameAndALookedUpOneHasItsOwn() async {
    let hub = RoutedHub(names: [110: "Garden hub", 111: "Valve"], listed: [110], containers: garden)
    let cache = MemoryCache()
    _ = await DevicePickerCatalog.read(
      credentials: credentials, slot: "hub-a", http: hub, cache: cache, log: log, languages: ["en"], policy: .refresh, now: t0)
    let held = await resolve(["hub-a:111"], hub: hub, cache: cache)
    XCTAssertEqual(held, [pick(111): "Garden hub" + DevicePickerCatalog.childSeparator + "Valve"])
    let asked = await resolve(["hub-a:111"], hub: hub, cache: MemoryCache())
    XCTAssertEqual(asked, [pick(111): "Valve"], "one tile does not say which container holds it")
  }

  // MARK: containers

  private func containers(
    _ picked: [String], hub: RoutedHub, cache: MemoryCache, memo: DevicePickerMemo? = nil
  ) async -> [DevicePick: DevicePickerContainer] {
    await DevicePickerCatalog.resolveContainers(
      picked: picked, credentials: credentials, slot: "hub-a", http: hub, cache: cache, log: log, languages: ["en"], memo: memo,
      now: t0.addingTimeInterval(3_600))
  }

  func testAPickedContainerIsNamedByTheHeldListWithoutAskingTheHub() async {
    let cache = MemoryCache(
      [
        DevicePickerEntry(id: 110, name: "Garden hub", icon: "sprout"),
        DevicePickerEntry(id: 111, name: "Garden hub › Valve", containerId: 110, containerName: "Garden hub"),
        DevicePickerEntry(id: 121, name: "Rain gauge", containerId: 120, containerName: "Weather"),
      ], fetchedAt: t0)
    let hub = RoutedHub(names: [:])
    let found = await containers(["hub-a:110", "hub-a:120"], hub: hub, cache: cache)
    XCTAssertEqual(found[pick(110)], DevicePickerContainer(id: 110, name: "Garden hub", icon: "sprout"))
    XCTAssertEqual(found[pick(120)]?.name, "Weather", "a container with no tile of its own is named by its children")
    XCTAssertTrue(hub.requests.isEmpty)
  }

  func testAContainerTheHeldListDoesNotNameIsAskedByItsOwnTile() async {
    let hub = RoutedHub(names: [110: "Garden hub"])
    let cache = kitchen(at: t0)
    let found = await containers(["hub-a:110", "hub-a:130"], hub: hub, cache: cache)
    XCTAssertEqual(found, [pick(110): DevicePickerContainer(id: 110, name: "Garden hub", icon: "lightbulb")])
    XCTAssertEqual(hub.askedIds, [[110, 130]])
    XCTAssertEqual(cache.saves, 0)
  }

  // MARK: the timing line

  func testTheLookupSaysCountsMsAndOriginAndNothingElse() async {
    let hub = RoutedHub(names: [102: "Hall thermostat"])
    _ = await resolve(["hub-a:101", "hub-a:102", "hub-a:103", "hub-b:9"], hub: hub, cache: kitchen(at: t0))
    let found = lines("device picker lookup")
    XCTAssertEqual(found.count, 1)
    let metadata = found.first?.metadata ?? [:]
    XCTAssertEqual(Set(metadata.keys), ["picks", "held", "asked", "named", "unresolved", "ms", "origin"])
    XCTAssertEqual(metadata["picks"], "4")
    XCTAssertEqual(metadata["held"], "1")
    XCTAssertEqual(metadata["asked"], "2")
    XCTAssertEqual(metadata["named"], "1")
    XCTAssertEqual(metadata["unresolved"], "2")
    XCTAssertEqual(metadata["origin"], "file+hub")
    XCTAssertNotNil(metadata["ms"].flatMap(Int.init))
    store.flush()
    let everything = store.readLogs(source: "test").flatMap { [$0.message] + ($0.metadata ?? [:]).values }
    XCTAssertFalse(everything.contains { $0.contains("Hall") || $0.contains("Kitchen") || $0.contains("hub-a") || $0.contains("102") })
  }

  func testTheLookupIsNotLoggedOnEveryRedraw() async {
    let memo = DevicePickerMemo()
    let hub = RoutedHub(names: [:])
    let cache = kitchen(at: t0)
    for seconds in [0.0, 1, 2, 3] {
      _ = await resolve(["hub-a:101"], hub: hub, cache: cache, memo: memo, now: t0.addingTimeInterval(seconds))
    }
    XCTAssertEqual(lines("device picker lookup").count, 1, "a lookup that asked nothing is said once per window")
    _ = await resolve(["hub-a:102"], hub: hub, cache: cache, memo: memo, now: t0.addingTimeInterval(4))
    XCTAssertEqual(lines("device picker lookup").count, 2, "one that asked the hub is always said")
    _ = await resolve(["hub-a:101"], hub: hub, cache: cache, memo: memo, now: t0.addingTimeInterval(DevicePickerCatalog.logWindow + 5))
    XCTAssertEqual(lines("device picker lookup").count, 3)
  }

  // MARK: the full read's batches

  private func manyDevices(_ count: Int) -> [Int: String] {
    Dictionary(uniqueKeysWithValues: (0..<count).map { (1_000 + $0, "Device \($0)") })
  }

  func testTheFullReadAsksItsBatchesTogetherAndKeepsTheHubsOrder() async {
    let count = WatchTilesWire.batchLimit * 6 + 3
    let hub = RoutedHub(names: manyDevices(count), listed: (0..<count).map { 1_000 + $0 })
    hub.slowBatch = 1_000
    let result = await DevicePickerCatalog.read(
      credentials: credentials, slot: "hub-a", http: hub, cache: MemoryCache(), log: log, languages: ["en"], policy: .refresh, now: t0)
    XCTAssertEqual(result.origin, .hub)
    XCTAssertEqual(result.entries.map(\.id), (0..<count).map { 1_000 + $0 }, "the first batch answered last: the order is still the hub's")
    XCTAssertEqual(hub.askedIds.count, 7)
    XCTAssertEqual(hub.maxInFlight, DevicePickerCatalog.concurrentBatches, "bounded, and not one at a time")
    XCTAssertLessThanOrEqual(DevicePickerCatalog.concurrentBatches, 4)
  }

  func testOneFailedBatchStillFailsTheWholeRead() async {
    let count = WatchTilesWire.batchLimit * 3
    let hub = RoutedHub(names: manyDevices(count), listed: (0..<count).map { 1_000 + $0 })
    hub.failingBatch = 1_000 + WatchTilesWire.batchLimit
    let cache = kitchen(at: nil)
    let result = await DevicePickerCatalog.read(
      credentials: credentials, slot: "hub-a", http: hub, cache: cache, log: log, languages: ["en"], policy: .refresh, now: t0)
    XCTAssertEqual(result.origin, .cache, "two batches of three is not the list")
    XCTAssertEqual(result.entries.map(\.id), [101])
    XCTAssertEqual(cache.saves, 0)
    XCTAssertEqual(lines("device picker hub not read").first?.metadata?["reason"], "tiles-unavailable")
  }
}
