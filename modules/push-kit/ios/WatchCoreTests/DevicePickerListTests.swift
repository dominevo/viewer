import XCTest

@testable import PushKitCore
@testable import WatchCore

/// A hub that answers a container the way the real one does (planning#1546): its tile is the one of the child it stands for
/// (`ref` is the child, `choiceFrom` the container) under the container's own name.
private final class StandInHub: HTTPSending, @unchecked Sendable {
  private let lock = NSLock()
  private var seen: [[Int]?] = []
  private let names: [Int: String]
  private let standIns: [Int: Int]
  private let icons: [Int: String]
  private let cameras: Set<Int>
  private let slow: Int?
  private let sections: String

  init(
    names: [Int: String], standIns: [Int: Int] = [:], icons: [Int: String] = [:], cameras: Set<Int> = [], slow: Int? = nil,
    sections: String = #"{"cameras":[],"devices":[],"locations":[]}"#
  ) {
    self.names = names
    self.icons = icons
    self.cameras = cameras
    self.slow = slow
    self.standIns = standIns
    self.sections = sections
  }

  /// `cameras`: the devices whose tile is a camera's. `slow`: the batch asking this id answers after the others.
  /// One element per request: the ids of a `getTiles`, nil for `listSections`.
  var requests: [[Int]?] { lock.withLock { seen } }

  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }

  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    let ids = Self.deviceIds(request)
    lock.withLock { seen.append(ids) }
    guard let ids else { return Self.envelope(sections) }
    if let slow, ids.contains(slow) { try await Task.sleep(nanoseconds: 50_000_000) }
    let tiles = ids.map { id in names[id].map { tile(id, $0) } ?? "null" }.joined(separator: ",")
    return Self.envelope(#"{"unchanged":false,"revision":"r","tiles":[\#(tiles)]}"#)
  }

  private func tile(_ id: Int, _ name: String) -> String {
    let ref = standIns[id] ?? id
    let choice = standIns[id] == nil ? "" : #""choiceFrom":\#(id),"#
    return
      #"{"v":1,"ref":{"kind":"device","deviceId":\#(ref)},\#(choice)"authority":\#(ref),"kind":"\#(cameras.contains(ref) ? "camera" : "switch")","state":"off","animation":"none","icon":"\#(icons[id] ?? "lightbulb")","name":"\#(name)","tone":"muted","stateText":{"key":"s","params":{},"text":"Off"},"value":null,"guarded":false,"primary":null,"primaryGated":false}"#
  }

  private static func envelope(_ json: String) -> HTTPResponse {
    HTTPResponse(status: 200, body: Data(#"{"result":{"data":{"json":\#(json)}}}"#.utf8))
  }

  private static func deviceIds(_ request: URLRequest) -> [Int]? {
    guard let url = request.url, url.path.hasSuffix("deviceTiles.getTiles"),
      let input = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "input" })?.value,
      let json = try? JSONSerialization.jsonObject(with: Data(input.utf8)) as? [String: Any]
    else { return nil }
    return (json["json"] as? [String: Any])?["deviceIds"] as? [Int]
  }
}

private final class MemoryCache: DevicePickerCache, @unchecked Sendable {
  var file: DevicePickerFile
  init(_ file: DevicePickerFile = DevicePickerFile()) { self.file = file }
  func load() -> DevicePickerFile { file }
  func save(_ file: DevicePickerFile) { self.file = file }
}

final class DevicePickerListTests: XCTestCase {
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "tok")
  private let t0 = Date(timeIntervalSince1970: 1_000_000)

  private func list(_ hub: StandInHub, cache: MemoryCache = MemoryCache()) async -> [DevicePickerEntry] {
    await DevicePickerCatalog.entries(
      credentials: credentials, slot: "hub-a", http: hub, cache: cache, log: nil, languages: ["en"], now: t0)
  }

  private func sections(
    cameras: [Int] = [], devices: [Int], locations: String = "[]", containers: String = "[]", more: String = ""
  ) -> String {
    #"{"cameras":\#(cameras),"devices":\#(devices),"locations":\#(locations),"containers":\#(containers)\#(more)}"#
  }

  // MARK: a container's tile is its child's, the answer is the container's

  private let blindNames = [101: "Living room blind", 102: "Position", 103: "Signal"]
  private let blind = #"[{"id":101,"primaryChildId":102,"childIds":[102,103]}]"#

  func testAContainerAndItsFirstChildInOneBatchAreBothListedByTheirOwnName() async {
    let hub = StandInHub(names: blindNames, standIns: [101: 102], sections: sections(devices: [101], containers: blind))
    let found = await list(hub)
    XCTAssertEqual(hub.requests, [nil, [101, 102, 103]])
    XCTAssertEqual(found.map(\.id), [101, 102, 103])
    XCTAssertEqual(found.map(\.name), ["Living room blind", "Position", "Signal"], "each by its own name, no container prefix")
    XCTAssertEqual(found.map(\.containerName), [nil, "Living room blind", "Living room blind"])
  }

  func testAContainerAndItsFirstChildInDifferentBatchesAreBothListedByTheirOwnName() async {
    let others = (0..<WatchTilesWire.batchLimit).map { 1_000 + $0 }
    let names = blindNames.merging(others.map { ($0, "Device \($0)") }) { first, _ in first }
    let hub = StandInHub(names: names, standIns: [101: 102], sections: sections(devices: [101] + others, containers: blind))
    let found = await list(hub)
    let batches = hub.requests.compactMap { $0 }
    XCTAssertEqual(batches.count, 2)
    XCTAssertFalse(batches.contains { $0.contains(101) && $0.contains(102) }, "the two are asked apart")
    XCTAssertEqual(found.prefix(3).map(\.id), [101, 102, 103])
    XCTAssertEqual(found.prefix(3).map(\.name), ["Living room blind", "Position", "Signal"])
    XCTAssertEqual(found.count, others.count + 3)
  }

  func testALookupNamesAContainerAndItsFirstChildEachByItsOwnName() async {
    for picked in [["hub-a:101", "hub-a:102"], ["hub-a:102", "hub-a:101"], ["hub-a:101"], ["hub-a:102"]] {
      let hub = StandInHub(names: blindNames, standIns: [101: 102])
      let found = await DevicePickerCatalog.resolve(
        picked: picked, credentials: credentials, slot: "hub-a", http: hub, cache: MemoryCache(), log: nil, languages: ["en"], now: t0)
      XCTAssertEqual(found.count, picked.count)
      for id in picked {
        XCTAssertEqual(DevicePick(id: id).flatMap { found[$0] }?.name, id == "hub-a:101" ? "Living room blind" : "Position", "\(picked)")
      }
    }
  }

  func testAContainersChildCarriesItsOwnIcon() async {
    let hub = StandInHub(
      names: blindNames, standIns: [101: 102], icons: [101: "blinds", 102: "ruler", 103: "signal"],
      sections: sections(devices: [101], containers: blind))
    let found = await list(hub)
    XCTAssertEqual(found.map(\.icon), ["blinds", "ruler", "signal"])
  }

  // MARK: every device under a listed device or a camera

  private func offered(
    cameras: [Int] = [], devices: [Int], containers: [(id: Int, children: [Int])], unanswered: Set<Int> = [],
    cameraTiles: Set<Int> = [], standIns: [Int: Int] = [:]
  ) async -> [DevicePickerEntry] {
    let json = containers.map { #"{"id":\#($0.id),"primaryChildId":null,"childIds":\#($0.children)}"# }.joined(separator: ",")
    let ids = Set(cameras + devices + containers.flatMap(\.children)).subtracting(unanswered)
    let names = Dictionary(uniqueKeysWithValues: ids.map { ($0, "Device \($0)") })
    return await list(
      StandInHub(
        names: names, standIns: standIns, cameras: cameraTiles,
        sections: sections(cameras: cameras, devices: devices, containers: "[\(json)]")))
  }

  func testACamerasAccessoriesAreOfferedAfterTheDevicesAndTheCameraIsNot() async {
    let found = await offered(cameras: [107, 106], devices: [101], containers: [(106, [109]), (107, [108])])
    XCTAssertEqual(found.map(\.id), [101, 108, 109], "in the cameras' order")
    XCTAssertEqual(found.map(\.containerName), [nil, nil, nil], "listSections gives a camera's id, not its name")
  }

  func testAContainerInsideAContainerIsFollowedByItsOwnChildren() async {
    for devices in [[101, 105], [101, 102, 105]] {
      let found = await offered(devices: devices, containers: [(101, [102, 104]), (102, [103])])
      XCTAssertEqual(found.map(\.id), [101, 102, 103, 104, 105], "\(devices)")
      XCTAssertEqual(found.map(\.containerName), [nil, "Device 101", "Device 102", "Device 101", nil], "the nearest parent")
    }
  }

  func testAContainerUnderACameraNamesItsOwnChildrensParent() async {
    let found = await offered(cameras: [107], devices: [], containers: [(107, [102]), (102, [103])])
    XCTAssertEqual(found.map(\.id), [102, 103])
    XCTAssertEqual(found.map(\.containerName), [nil, "Device 102"])
  }

  func testTheChildrenOfANestedContainerWithNoTileAreStillOffered() async {
    let found = await offered(devices: [101], containers: [(101, [102]), (102, [103])], unanswered: [102])
    XCTAssertEqual(found.map(\.id), [101, 103])
    XCTAssertEqual(found.map(\.containerName), [nil, nil])
  }

  /// The hub lists such a camera only among the container's children, never in `cameras`: its tile is what says it is one.
  func testACameraInsideAContainerIsNotOfferedButItsAccessoriesAre() async {
    let found = await offered(devices: [101], containers: [(101, [102, 107]), (107, [108])], cameraTiles: [107])
    XCTAssertEqual(found.map(\.id), [101, 102, 108])
    XCTAssertEqual(found.map(\.containerName), [nil, "Device 101", "Device 107"], "its tile was asked, so its name is known")
  }

  func testAContainerThatStandsForItsCameraIsStillOffered() async {
    let found = await offered(devices: [101], containers: [(101, [107])], cameraTiles: [107], standIns: [101: 107])
    XCTAssertEqual(found.map(\.id), [101], "its tile is the camera's, but the container is not a camera")
  }

  func testTheChildrenOfAContainerListedNowhereElseAreStillOffered() async {
    let found = await offered(devices: [101], containers: [(110, [111])])
    XCTAssertEqual(found.map(\.id), [101, 111], "every device asked for is offered")
  }

  func testContainersListedNowhereElseLoseNothingWhateverTheirOrder() async {
    let inner = (id: 102, children: [103]), outer = (id: 110, children: [102])
    for containers in [[inner, outer], [outer, inner]] {
      let found = await offered(devices: [101], containers: containers)
      XCTAssertEqual(found.map(\.id), [101, 102, 103], "\(containers)")
      XCTAssertEqual(found.map(\.containerName), [nil, nil, "Device 102"], "\(containers)")
    }
  }

  func testContainersThatOnlyHoldEachOtherAreAllOffered() async {
    let found = await offered(devices: [101], containers: [(110, [111]), (111, [110])])
    XCTAssertEqual(found.map(\.id), [101, 110, 111])
  }

  func testSeveralBatchesKeepTheHubsOrderWhateverAnswersFirst() async {
    let others = (0..<(WatchTilesWire.batchLimit * (DevicePickerCatalog.concurrentBatches + 1))).map { 2_000 - $0 }
    let names = blindNames.merging(others.map { ($0, "Device \($0)") }) { first, _ in first }
    let hub = StandInHub(
      names: names, standIns: [101: 102], slow: others[0], sections: sections(devices: others + [101], containers: blind))
    let found = await list(hub)
    XCTAssertGreaterThan(hub.requests.compactMap { $0 }.count, DevicePickerCatalog.concurrentBatches, "more than one wave")
    XCTAssertEqual(found.map(\.id), others + [101, 102, 103])
    XCTAssertEqual(found.map(\.name), found.map { names[$0.id] ?? "" })
  }

  func testEachDeviceIsOfferedOnceAtItsFirstPlace() async {
    let found = await offered(cameras: [107], devices: [101, 104], containers: [(101, [102]), (104, [102, 103]), (107, [103, 105])])
    XCTAssertEqual(found.map(\.id), [101, 102, 104, 103, 105])
    XCTAssertEqual(found.map(\.containerName), [nil, "Device 101", nil, "Device 104", nil])
  }

  func testContainersThatHoldEachOtherAreOfferedOnce() async {
    let found = await offered(devices: [101], containers: [(101, [102, 101]), (102, [103, 101])])
    XCTAssertEqual(found.map(\.id), [101, 102, 103])
  }

  // MARK: the second line: parent, room, add-on

  /// The rooms of the devices that are rows of their own; the hub never puts a container's child here.
  private let rooms =
    #"[{"id":"k","name":"Kitchen","deviceIds":[104]},{"id":"l","name":"Living room","deviceIds":[101]}]"#
  /// What a hub that sends the children's own rooms adds.
  private let childRooms = #","childLocations":[{"id":"r","name":"Room 2","icon":"sofa","deviceIds":[103]}]"#
  private let sources =
    #","sources":[{"id":"addon-a","name":"Radio bridge","deviceIds":[101,102,103]},{"id":"addon-b","name":"Wi-Fi devices","deviceIds":[104]}]"#

  private func house(_ more: String) -> StandInHub {
    StandInHub(
      names: blindNames.merging([104: "Kitchen lamp", 105: "Spare plug"]) { first, _ in first }, standIns: [101: 102],
      sections: sections(devices: [104, 101, 105], locations: rooms, containers: blind, more: more))
  }

  func testTheListIsFlatInTheHubsOrderWithEachContainerFollowedByItsChildren() async {
    let found = await list(house(sources))
    XCTAssertEqual(found.map(\.id), [104, 101, 102, 103, 105])
  }

  func testTheSubtitleNamesTheParentTheRoomAndTheAddonAndSkipsTheUnknownOnes() async {
    let found = await list(house(sources + childRooms))
    XCTAssertEqual(
      found.map(\.subtitle),
      [
        "Kitchen · Wi-Fi devices",
        "Living room · Radio bridge",
        "Living room blind · Radio bridge",  // no room of its own
        "Living room blind · Room 2 · Radio bridge",
        nil,
      ])
  }

  func testWithoutChildRoomsAChildHasNoRoomAndNeverBorrowsItsContainers() async {
    for more in ["", #","childLocations":null"#, #","childLocations":"x""#, #","childLocations":[7,{"id":"r","deviceIds":[103]}]"#] {
      let found = await list(house(sources + more))
      XCTAssertEqual(found.map(\.id), [104, 101, 102, 103, 105], more)
      XCTAssertEqual(found.map(\.room), ["Kitchen", "Living room", nil, nil, nil], more)
      XCTAssertEqual(found.map(\.source), ["Wi-Fi devices", "Radio bridge", "Radio bridge", "Radio bridge", nil], more)
    }
  }

  func testAChildsRoomIsReadOnlyFromTheChildrensRooms() async {
    let names = [101: "Garden hub", 102: "Valve"]
    let json = sections(
      devices: [101], locations: #"[{"id":"k","name":"Kitchen","deviceIds":[101,102]}]"#,
      containers: #"[{"id":101,"primaryChildId":null,"childIds":[102]}]"#,
      more: #","childLocations":[{"id":"r","name":"Room 2","deviceIds":[101,102]}]"#)
    let found = await list(StandInHub(names: names, sections: json))
    XCTAssertEqual(found.map(\.room), ["Kitchen", "Room 2"])
  }

  func testWithoutSourcesTheSubtitleSimplyHasNoAddon() async {
    let expected = [
      "Kitchen", "Living room", "Living room blind", "Living room blind · Room 2", nil,
    ]
    for more in ["", #","sources":null"#, #","sources":"x""#, #","sources":{"id":"a"}"#, #","sources":[7,{"id":"a","deviceIds":[104]}]"#] {
      let found = await list(house(childRooms + more))
      XCTAssertEqual(found.map(\.subtitle), expected, more)
    }
  }

  private func decoded(_ json: String) -> WatchSections? {
    let data = Data(#"{"result":{"data":{"json":\#(json)}}}"#.utf8)
    guard case .sections(let found) = WatchTilesWire.decodeSections(status: 200, data: data) else { return nil }
    return found
  }

  func testSourcesDecodeAndAbsentOrMalformedIsNotKnown() {
    XCTAssertEqual(
      decoded(sections(devices: [104], more: sources))?.sources,
      [
        WatchDeviceSource(id: "addon-a", name: "Radio bridge", deviceIds: [101, 102, 103]),
        WatchDeviceSource(id: "addon-b", name: "Wi-Fi devices", deviceIds: [104]),
      ])
    XCTAssertEqual(decoded(sections(devices: [104], more: #","sources":[]"#))?.sources, [])
    for more in ["", #","sources":"x""#] {
      let found = decoded(sections(devices: [104], locations: rooms, containers: blind, more: more))
      XCTAssertNotNil(found)
      XCTAssertNil(found?.sources, "not known, never none")
      XCTAssertEqual(found?.devices, [104], "the rest is read as usual")
      XCTAssertEqual(found?.rooms.count, 2)
      XCTAssertEqual(found?.containers.count, 1)
    }
    let partly = decoded(sections(devices: [], more: #","sources":[{"id":"a","name":""},{"id":"b","name":"B","deviceIds":["x",104]}]"#))
    XCTAssertEqual(partly?.sources, [WatchDeviceSource(id: "b", name: "B", deviceIds: [104])])
  }

  // MARK: search

  private func search(_ query: String) async -> [Int] {
    DevicePickerCatalog.matching(await list(house(sources + childRooms)), query: query).map(\.id)
  }

  func testASearchMatchesTheNameOrAnyPartOfTheSubtitle() async {
    let expected: [(String, [Int])] = [
      ("position", [102]), ("ROOM 2", [103]), ("wi-fi", [104]), ("radio", [101, 102, 103]), ("living room blind", [101, 102, 103]),
      ("spare", [105]), ("nothing like it", []),
    ]
    for (query, ids) in expected {
      let found = await search(query)
      XCTAssertEqual(found, ids, query)
    }
  }

  func testEveryWordMustMatchSomeFieldInAnyOrder() async {
    let expected: [(String, [Int])] = [
      ("kitchen wi-fi", [104]), ("wi-fi kitchen", [104]), ("radio room 2", [103]), ("kitchen radio", []), ("  signal \n radio ", [103]),
    ]
    for (query, ids) in expected {
      let found = await search(query)
      XCTAssertEqual(found, ids, query)
    }
  }

  func testAnEmptySearchOffersEverything() async {
    let all = await search("  ")
    XCTAssertEqual(all, [104, 101, 102, 103, 105])
  }

  func testASearchIgnoresCaseAndDiacritics() {
    let entries = [DevicePickerEntry(id: 101, name: "Café light", room: "Città"), DevicePickerEntry(id: 102, name: "Cafe fan")]
    XCTAssertEqual(DevicePickerCatalog.matching(entries, query: "CAFE").map(\.id), [101, 102])
    XCTAssertEqual(DevicePickerCatalog.matching(entries, query: "citta").map(\.id), [101])
    XCTAssertEqual(DevicePickerCatalog.matching(entries, query: "càfé").map(\.id), [101, 102])
  }

  // MARK: a pick shown again

  func testAHeldPickKeepsItsSubtitleAndALookedUpOneHasItsNameAlone() async {
    let cache = MemoryCache()
    _ = await list(house(sources + childRooms), cache: cache)
    let pick = DevicePick(slot: "hub-a", deviceId: 103)
    let silent = StandInHub(names: [:])
    let held = await DevicePickerCatalog.resolve(
      picked: [pick.id], credentials: credentials, slot: "hub-a", http: silent, cache: cache, log: nil, languages: ["en"], now: t0)
    XCTAssertEqual(held[pick]?.name, "Signal")
    XCTAssertEqual(held[pick]?.subtitle, "Living room blind · Room 2 · Radio bridge")
    XCTAssertEqual(silent.requests, [])
    let asked = await DevicePickerCatalog.resolve(
      picked: [pick.id], credentials: credentials, slot: "hub-a", http: StandInHub(names: blindNames), cache: MemoryCache(), log: nil,
      languages: ["en"], now: t0)
    XCTAssertEqual(asked[pick]?.name, "Signal")
    XCTAssertNil(asked[pick]?.subtitle, "one tile does not say which container, room or add-on")
  }

  // MARK: a list an older build kept

  /// What the previous build wrote: no format, and the container's name on its first child.
  private func olderFile() throws -> DevicePickerFile {
    let stamp = t0.timeIntervalSinceReferenceDate
    let json = #"{"slot":"hub-a","fetchedAt":\#(stamp),"entries":[{"id":102,"name":"Living room blind","icon":"blinds"}]}"#
    return try JSONDecoder().decode(DevicePickerFile.self, from: Data(json.utf8))
  }

  func testAnOlderFileStillDecodesAndIsReplacedByTheHubsList() async throws {
    let older = try olderFile()
    XCTAssertEqual(older.entries.map(\.id), [102])
    XCTAssertEqual(older.fetchedAt, t0)
    for policy in [DevicePickerPolicy.refresh, .search] {
      let cache = MemoryCache(older)
      let result = await DevicePickerCatalog.read(
        credentials: credentials, slot: "hub-a", http: house(""), cache: cache, log: nil, languages: ["en"], policy: policy,
        memo: DevicePickerMemo(), now: t0.addingTimeInterval(1))
      XCTAssertEqual(result.origin, .hub, "within the freshness window, and still not served")
      XCTAssertEqual(result.entries.first { $0.id == 102 }?.name, "Position")
      XCTAssertEqual(cache.file.format, DevicePickerFile.currentFormat)
      XCTAssertEqual(cache.file.entries, result.entries)
    }
  }

  func testAnOlderFileIsNotOfferedOfflineEither() async throws {
    let cache = MemoryCache(try olderFile())
    let result = await DevicePickerCatalog.read(
      credentials: nil, slot: "hub-a", http: StandInHub(names: [:]), cache: cache, log: nil, languages: ["en"], now: t0)
    XCTAssertEqual(result, DevicePickerResult(entries: [], origin: .none), "its row says the container and picks the child")
  }

  func testAnOlderFileNamesNoPick() async throws {
    let hub = StandInHub(names: blindNames, standIns: [101: 102])
    let found = await DevicePickerCatalog.resolve(
      picked: ["hub-a:102"], credentials: credentials, slot: "hub-a", http: hub, cache: MemoryCache(try olderFile()), log: nil,
      languages: ["en"], now: t0)
    XCTAssertEqual(found[DevicePick(slot: "hub-a", deviceId: 102)]?.name, "Position")
    XCTAssertEqual(hub.requests, [[102]])
  }

  func testAFileOfThisBuildSurvivesTheDiskWithEverythingItSays() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent("picker-\(UUID().uuidString)", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = DevicePickerStore(directory: directory)
    let written = await DevicePickerCatalog.read(
      credentials: credentials, slot: "hub-a", http: house(sources + childRooms), cache: store, log: nil, languages: ["en"], now: t0)
    let served = await DevicePickerCatalog.read(
      credentials: nil, slot: "hub-a", http: StandInHub(names: [:]), cache: store, log: nil, languages: ["en"], now: t0)
    XCTAssertEqual(served.origin, .fresh)
    XCTAssertEqual(served.entries, written.entries)
    XCTAssertEqual(served.entries.last { $0.source != nil }?.subtitle, "Living room blind · Room 2 · Radio bridge")
  }
}
