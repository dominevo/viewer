import XCTest

@testable import PushKitCore
@testable import WatchCore

/// A picked container is drawn as its primary child (planning#1507) and its design follows the container's choice (planning#1420).
/// Fixtures: pick 101 is a container whose tile stands in for child 102; 103 is a plain pick.
private final class StandInHub: HTTPSending, @unchecked Sendable {
  private let lock = NSLock()
  private var answers: [HTTPResponse]
  private(set) var requests: [URLRequest] = []
  init(_ answers: [HTTPResponse]) { self.answers = answers }
  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    lock.lock()
    defer { lock.unlock() }
    requests.append(request)
    guard !answers.isEmpty else { throw URLError(.notConnectedToInternet) }
    return answers.removeFirst()
  }
  func input(_ index: Int) throws -> [String: Any] {
    let url = try XCTUnwrap(requests[index].url)
    let value = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "input" }?.value)
    let root = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(value.utf8)) as? [String: Any])
    return (root["json"] as? [String: Any]) ?? root
  }
}

final class StandInDesignsTests: XCTestCase {
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "tok")
  private var directory: URL!

  override func setUp() {
    directory = FileManager.default.temporaryDirectory.appendingPathComponent("standin-\(UUID().uuidString)", isDirectory: true)
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
  }

  override func tearDown() { try? FileManager.default.removeItem(at: directory) }

  private func entry(_ id: Int, _ version: String) throws -> [String: Any] {
    let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("Tests/Fixtures/levels/light.json")
    let root = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
    return [
      "unchanged": false, "deviceId": id, "designVersion": version, "design": root["design"] as Any,
      "commands": root["commands"] as Any, "controls": root["controls"] as Any,
    ]
  }

  private func answer(_ designs: [[String: Any]] = [], unavailable: [Int] = []) throws -> HTTPResponse {
    let json = try JSONSerialization.data(withJSONObject: ["designs": designs, "unavailable": unavailable, "failed": [Int]()])
    return HTTPResponse(status: 200, body: Data(#"{"result":{"data":{"json":\#(String(decoding: json, as: UTF8.self))}}}"#.utf8))
  }

  private func unchanged(_ id: Int, _ version: String) -> [String: Any] { ["unchanged": true, "deviceId": id, "designVersion": version] }

  private func read(
    _ hub: StandInHub, _ ids: [Int], standIn: [Int: Int]? = nil, cache: LevelDesignCache
  ) async -> [Int: LevelDesign] {
    await LevelDesignsRead.read(
      credentials: credentials, deviceIds: ids, slot: "hub-a", cache: cache, http: hub, languages: ["en"], standIn: standIn)
  }

  // MARK: the wire

  func testTheChoiceMapIsSentAndAnEmptyOneIsNot() throws {
    let hub = URL(string: "https://hub.example.com")!
    let plain = try XCTUnwrap(LevelDesignsWire.request(hub: hub, token: "t", deviceIds: [101, 103], known: [101: "v1"], locale: "en"))
    let empty = try XCTUnwrap(
      LevelDesignsWire.request(hub: hub, token: "t", deviceIds: [101, 103], known: [101: "v1"], locale: "en", choiceFrom: [:]))
    XCTAssertEqual(plain.url, empty.url, "no choice anywhere: the request is the one it always was")
    XCTAssertFalse(plain.url?.absoluteString.contains("choiceFrom") ?? true)
    let chosen = try XCTUnwrap(
      LevelDesignsWire.request(hub: hub, token: "t", deviceIds: [102, 103], known: [:], locale: "en", choiceFrom: [102: 101, 999: 5]))
    let decoded = try XCTUnwrap(
      URLComponents(url: try XCTUnwrap(chosen.url), resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "input" }?.value)
    let root = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(decoded.utf8)) as? [String: Any])
    let json = (root["json"] as? [String: Any]) ?? root
    XCTAssertEqual(json["choiceFrom"] as? [String: Int], ["102": 101], "only the devices of this call")
  }

  // MARK: LevelDesignsRead

  func testAStandInIsAskedForTheChildWithTheMapAndKeyedByThePick() async throws {
    let cache = LevelDesignCache(directory: directory)
    let hub = StandInHub([try answer([try entry(102, "v1")])])
    let got = await read(hub, [101], standIn: [101: 102], cache: cache)
    XCTAssertEqual(try hub.input(0)["deviceIds"] as? [Int], [102])
    XCTAssertEqual(try hub.input(0)["choiceFrom"] as? [String: Int], ["102": 101])
    XCTAssertEqual(got[101]?.standIn, 102)
    XCTAssertNil(got[102], "the design is the pick's, not the child's")
  }

  /// The hub keeps only the choices of the ids a call ASKS for and applies each to that id's model (`getDeviceDesigns`:
  /// `ownChoicesOf(caller, choices, deviceIds)` then `choices.get(deviceId)`), while `getTiles` is asked for the container and
  /// takes the choice under the container's id. So a person's value of a picked container goes under the CHILD's id here, beside
  /// the `choiceFrom` that names the container; under the container's id the hub would drop it.
  func testTheOwnValueOfAStandInIsSentUnderTheChildTheCallAsksFor() async throws {
    let cache = LevelDesignCache(directory: directory)
    let hub = StandInHub([try answer([try entry(102, "v1")])])
    let got = await LevelDesignsRead.read(
      credentials: credentials, deviceIds: [101], slot: "hub-a", cache: cache, http: hub, languages: ["en"], standIn: [101: 102],
      ownValues: [101: "measurement:humidity"])
    let input = try hub.input(0)
    XCTAssertEqual(input["deviceIds"] as? [Int], [102])
    XCTAssertEqual(input["choiceFrom"] as? [String: Int], ["102": 101])
    let choices = try XCTUnwrap(input["choices"] as? [[String: Any]])
    XCTAssertEqual(choices.count, 1)
    XCTAssertEqual(choices.first?["deviceId"] as? Int, 102)
    XCTAssertEqual(choices.first?["choice"] as? [String: String], ["primaryValue": "measurement:humidity"])
    XCTAssertEqual(got[101]?.ownValue, "measurement:humidity", "kept under the pick, with the value it was read under")
  }

  func testTheNextRefreshRemembersTheChildInOneCallWithTheHeldVersion() async throws {
    let cache = LevelDesignCache(directory: directory)
    _ = await read(StandInHub([try answer([try entry(102, "v1")])]), [101], standIn: [101: 102], cache: cache)
    let hub = StandInHub([try answer([unchanged(102, "v1")])])
    let got = await read(hub, [101], cache: cache)
    XCTAssertEqual(hub.requests.count, 1)
    XCTAssertEqual(try hub.input(0)["deviceIds"] as? [Int], [102])
    XCTAssertEqual(try hub.input(0)["choiceFrom"] as? [String: Int], ["102": 101])
    XCTAssertEqual(try hub.input(0)["known"] as? [String: String], ["102": "v1"])
    XCTAssertEqual(got[101]?.standIn, 102)
  }

  func testAChangedChoiceSendsNoKnownAndANoLongerStandingInAsksThePick() async throws {
    let cache = LevelDesignCache(directory: directory)
    _ = await read(StandInHub([try answer([try entry(102, "v1")])]), [101], standIn: [101: 102], cache: cache)
    let other = StandInHub([try answer([try entry(104, "v9")])])
    let moved = await read(other, [101], standIn: [101: 104], cache: cache)
    XCTAssertNil(try other.input(0)["known"], "a version held for another child is not the client's")
    XCTAssertEqual(moved[101]?.standIn, 104)
    let own = StandInHub([try answer([try entry(101, "v2")])])
    let back = await read(own, [101], standIn: [:], cache: cache)
    XCTAssertEqual(try own.input(0)["deviceIds"] as? [Int], [101])
    XCTAssertNil(try own.input(0)["choiceFrom"])
    XCTAssertNil(back[101]?.standIn)
  }

  func testAFailedReadKeepsOnlyWhatWasReadForTheSameStandIn() async throws {
    let cache = LevelDesignCache(directory: directory)
    _ = await read(StandInHub([try answer([try entry(102, "v1")])]), [101], standIn: [101: 102], cache: cache)
    let same = await read(StandInHub([]), [101], standIn: [101: 102], cache: cache)
    XCTAssertEqual(same[101]?.version, "v1")
    let different = await read(StandInHub([]), [101], standIn: [101: 104], cache: cache)
    XCTAssertTrue(different.isEmpty, "a design read for another child is never drawn")
    let none = await read(StandInHub([]), [101], standIn: [:], cache: cache)
    XCTAssertTrue(none.isEmpty)
  }

  func testAnOldCacheEntryWithoutAStandInLoadsAsOwn() async throws {
    let cache = LevelDesignCache(directory: directory)
    let old = try XCTUnwrap(LevelDesignsWire.whole(try entry(103, "v1"), id: 103, version: "v1"))
    cache.save(slot: "hub-a", designs: [103: old])
    let hub = StandInHub([try answer([unchanged(103, "v1")])])
    let got = await read(hub, [103], cache: cache)
    XCTAssertNil(cache.load(slot: "hub-a")[103]?.standIn)
    XCTAssertEqual(try hub.input(0)["known"] as? [String: String], ["103": "v1"])
    XCTAssertNil(try hub.input(0)["choiceFrom"])
    XCTAssertEqual(got[103]?.version, "v1")
  }

  func testAChildPickedAloneAndStandingInIsAskedTwiceAndTheDesignsNeverMix() async throws {
    let cache = LevelDesignCache(directory: directory)
    let hub = StandInHub([try answer([try entry(102, "own")]), try answer([try entry(102, "chosen")])])
    let got = await read(hub, [102, 101], standIn: [101: 102], cache: cache)
    XCTAssertEqual(hub.requests.count, 2)
    XCTAssertNil(try hub.input(0)["choiceFrom"])
    XCTAssertEqual(try hub.input(1)["choiceFrom"] as? [String: Int], ["102": 101])
    XCTAssertEqual(got[102]?.version, "own")
    XCTAssertNil(got[102]?.standIn)
    XCTAssertEqual(got[101]?.version, "chosen")
    XCTAssertEqual(got[101]?.standIn, 102)
    // Next refresh: each carries its own version.
    let next = StandInHub([try answer([unchanged(102, "own")]), try answer([unchanged(102, "chosen")])])
    _ = await read(next, [102, 101], cache: cache)
    XCTAssertEqual(try next.input(0)["known"] as? [String: String], ["102": "own"])
    XCTAssertEqual(try next.input(1)["known"] as? [String: String], ["102": "chosen"])
  }

  func testNoStandInAnywhereIsTheRequestItAlwaysWas() async throws {
    let cache = LevelDesignCache(directory: directory)
    let hub = StandInHub([try answer([try entry(101, "v1"), try entry(103, "v1")])])
    _ = await read(hub, [101, 103], cache: cache)
    XCTAssertEqual(hub.requests.count, 1)
    XCTAssertEqual(try hub.input(0)["deviceIds"] as? [Int], [101, 103])
    XCTAssertNil(try hub.input(0)["choiceFrom"])
  }

  // MARK: LevelDevicesRead

  private func tile(ref: Int, name: String, choiceFrom: Int?) -> WatchTile {
    WatchTile(
      ref: .device(ref), authority: ref, kind: "light", name: name, stateText: "On", value: nil, tone: .muted, guarded: false,
      primary: nil, primaryGated: false, secondary: [], choiceFrom: choiceFrom)
  }

  private struct Tiles: WidgetTilesSource {
    let list: [WatchTile]
    func tiles(deviceIds: [Int]) async -> [WatchTile] { list }
  }

  private struct NoValues: WidgetValueSource {
    func values(for sources: [WidgetSource]) async -> [WidgetValue] { sources.map { _ in WidgetValue(value: .number(1)) } }
  }

  private final class Calls: @unchecked Sendable {
    private let lock = NSLock()
    private(set) var list: [(ids: [Int], standIn: [Int: Int]?)] = []
    func add(_ ids: [Int], _ standIn: [Int: Int]?) {
      lock.lock()
      list.append((ids, standIn))
      lock.unlock()
    }
  }

  private func design(_ pick: Int, standIn: Int?) throws -> LevelDesign {
    try XCTUnwrap(LevelDesignsWire.whole(try entry(pick, "v1"), id: pick, version: "v1")).standing(for: pick, in: standIn)
  }

  private func draw(
    _ list: [WatchTile], picks: [String], remembered: [Int: LevelDesign], reread: [Int: LevelDesign] = [:], calls: Calls
  ) async -> [LevelDevice] {
    await LevelDevicesRead.read(
      picks: picks, signedInSlot: "hub-a", tiles: Tiles(list: list), values: NoValues(),
      designs: { ids, standIn in
        calls.add(ids, standIn)
        return standIn == nil ? remembered : reread.filter { ids.contains($0.key) }
      }, log: nil)
  }

  func testAPickedContainerIsDrawnFromItsStandInTileUnderTheContainersName() async throws {
    let calls = Calls()
    let shown = await draw(
      [tile(ref: 102, name: "Kitchen", choiceFrom: 101)], picks: ["hub-a:101"],
      remembered: [101: try design(101, standIn: 102)], calls: calls)
    XCTAssertEqual(shown.count, 1)
    XCTAssertEqual(shown.first?.name, "Kitchen")
    XCTAssertEqual(shown.first?.tile.choiceFrom, 101)
    XCTAssertEqual(calls.list.count, 1, "the remembered stand-in agrees with the tile: no second call")
  }

  func testAFirstTimeContainerCostsOneExtraReadForThatPickOnly() async throws {
    let calls = Calls()
    let shown = await draw(
      [tile(ref: 102, name: "Kitchen", choiceFrom: 101), tile(ref: 103, name: "Lamp", choiceFrom: nil)],
      picks: ["hub-a:101", "hub-a:103"], remembered: [101: try design(101, standIn: nil), 103: try design(103, standIn: nil)],
      reread: [101: try design(101, standIn: 102)], calls: calls)
    XCTAssertEqual(calls.list.count, 2)
    XCTAssertEqual(calls.list[1].ids, [101])
    XCTAssertEqual(calls.list[1].standIn, [101: 102])
    XCTAssertEqual(shown.map(\.tile.ref), [.device(102), .device(103)], "pick order kept")
  }

  func testAChoiceThatWentAwayAsksTheMapEmptyAndDrawsTheOwnDesign() async throws {
    let calls = Calls()
    let shown = await draw(
      [tile(ref: 101, name: "Kitchen", choiceFrom: nil)], picks: ["hub-a:101"],
      remembered: [101: try design(101, standIn: 102)], reread: [101: try design(101, standIn: nil)], calls: calls)
    XCTAssertEqual(calls.list.count, 2)
    XCTAssertEqual(calls.list[1].standIn, [:])
    XCTAssertEqual(shown.count, 1)
  }

  func testAFailedSecondReadDrawsNothingForThatPickAndNeverTheStaleDesign() async throws {
    let calls = Calls()
    let shown = await draw(
      [tile(ref: 102, name: "Kitchen", choiceFrom: 101), tile(ref: 103, name: "Lamp", choiceFrom: nil)],
      picks: ["hub-a:101", "hub-a:103"], remembered: [101: try design(101, standIn: nil), 103: try design(103, standIn: nil)],
      calls: calls)
    XCTAssertEqual(shown.map(\.tile.ref), [.device(103)])
  }

  func testNoContainerPickedIsOneCallAndNoMap() async throws {
    let calls = Calls()
    let shown = await draw(
      [tile(ref: 103, name: "Lamp", choiceFrom: nil)], picks: ["hub-a:103"], remembered: [103: try design(103, standIn: nil)],
      calls: calls)
    XCTAssertEqual(shown.count, 1)
    XCTAssertEqual(calls.list.count, 1)
    XCTAssertNil(calls.list[0].standIn)
  }

  func testTheChildPickedAloneKeepsItsOwnTileWhenAContainerStandsInForIt() async throws {
    let calls = Calls()
    let shown = await draw(
      [tile(ref: 102, name: "Kitchen", choiceFrom: 101), tile(ref: 102, name: "Fan", choiceFrom: nil)],
      picks: ["hub-a:102", "hub-a:101"],
      remembered: [102: try design(102, standIn: nil), 101: try design(101, standIn: 102)], calls: calls)
    XCTAssertEqual(shown.map(\.tile.name), ["Fan", "Kitchen"])
    XCTAssertEqual(shown.last?.name, "Kitchen")
    XCTAssertEqual(calls.list.count, 1)
  }

  func testACommandOfAStandInTileOpensTheContainer() throws {
    let command = WidgetCommand(ref: .device(102), action: "device.open", choiceFrom: 101)
    XCTAssertEqual(WidgetDeepLink.url(for: command, scheme: "dominevo")?.absoluteString, "dominevo://device/101")
    let own = WidgetCommand(ref: .device(102), action: "device.open")
    XCTAssertEqual(WidgetDeepLink.url(for: own, scheme: "dominevo")?.absoluteString, "dominevo://device/102")
  }
}
