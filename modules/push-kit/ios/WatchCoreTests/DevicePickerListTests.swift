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
  private let sections: String

  init(names: [Int: String], standIns: [Int: Int] = [:], sections: String = #"{"cameras":[],"devices":[],"locations":[]}"#) {
    self.names = names
    self.standIns = standIns
    self.sections = sections
  }

  /// One element per request: the ids of a `getTiles`, nil for `listSections`.
  var requests: [[Int]?] { lock.withLock { seen } }

  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }

  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    let ids = Self.deviceIds(request)
    lock.withLock { seen.append(ids) }
    guard let ids else { return Self.envelope(sections) }
    let tiles = ids.map { id in names[id].map { tile(id, $0) } ?? "null" }.joined(separator: ",")
    return Self.envelope(#"{"unchanged":false,"revision":"r","tiles":[\#(tiles)]}"#)
  }

  private func tile(_ id: Int, _ name: String) -> String {
    let ref = standIns[id] ?? id
    let choice = standIns[id] == nil ? "" : #""choiceFrom":\#(id),"#
    return
      #"{"v":1,"ref":{"kind":"device","deviceId":\#(ref)},\#(choice)"authority":\#(ref),"kind":"switch","state":"off","animation":"none","icon":"lightbulb","name":"\#(name)","tone":"muted","stateText":{"key":"s","params":{},"text":"Off"},"value":null,"guarded":false,"primary":null,"primaryGated":false}"#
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

  private func sections(devices: [Int], locations: String = "[]", containers: String = "[]", more: String = "") -> String {
    #"{"cameras":[],"devices":\#(devices),"locations":\#(locations),"containers":\#(containers)\#(more)}"#
  }

  // MARK: a container's tile is its child's, the answer is the container's

  private let blindNames = [101: "Living room blind", 102: "Position", 103: "Signal"]
  private let blind = #"[{"id":101,"primaryChildId":102,"childIds":[102,103]}]"#

  func testAContainerAndItsFirstChildInOneBatchAreBothListedByTheirOwnName() async {
    let hub = StandInHub(names: blindNames, standIns: [101: 102], sections: sections(devices: [101], containers: blind))
    let found = await list(hub)
    XCTAssertEqual(hub.requests, [nil, [101, 102, 103]])
    XCTAssertEqual(found.map(\.id), [101, 102, 103])
    XCTAssertEqual(found.map(\.name), ["Living room blind", "Living room blind › Position", "Living room blind › Signal"])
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
    XCTAssertEqual(found.prefix(3).map(\.name), ["Living room blind", "Living room blind › Position", "Living room blind › Signal"])
    XCTAssertEqual(found.count, others.count + 3)
  }

  func testALookupNamesAContainerAndItsFirstChildEachByItsOwnName() async {
    for picked in [["hub-a:101", "hub-a:102"], ["hub-a:102", "hub-a:101"], ["hub-a:101"], ["hub-a:102"]] {
      let hub = StandInHub(names: blindNames, standIns: [101: 102])
      let found = await DevicePickerCatalog.resolve(
        picked: picked, credentials: credentials, slot: "hub-a", http: hub, cache: MemoryCache(), log: nil, languages: ["en"], now: t0)
      XCTAssertEqual(found.count, picked.count)
      for id in picked {
        XCTAssertEqual(DevicePick(id: id).flatMap { found[$0] }, id == "hub-a:101" ? "Living room blind" : "Position", "\(picked)")
      }
    }
  }
}
