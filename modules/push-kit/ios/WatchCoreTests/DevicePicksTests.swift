import XCTest

@testable import PushKitCore
@testable import WatchCore

private final class CountingSource: WidgetTilesSource, @unchecked Sendable {
  private(set) var asked: [[Int]] = []
  func tiles(deviceIds: [Int]) async -> [WatchTile] {
    asked.append(deviceIds)
    return []
  }
}

/// A picked device names its hub (planning#1399, fix round 1): the entity id is `<slot>:<deviceId>`, and a pick from
/// another hub is never read and never run.
final class DevicePicksTests: XCTestCase {
  private var store: PushKitLogStore!
  private var log: PushKitLog!

  override func setUp() {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("picks-\(UUID().uuidString)", isDirectory: true)
    store = PushKitLogStore(directory: dir, maxEntries: 50, flushInterval: 60)
    log = PushKitLog(subsystem: "test", source: "test", store: store)
  }

  private func lines() -> [PushKitLogEntry] {
    store.flush()
    return store.readLogs(source: "test")
  }

  func testTheIdNamesTheHubAndReadsBack() {
    XCTAssertEqual(DevicePick(slot: "hub-a", deviceId: 4).id, "hub-a:4")
    XCTAssertEqual(DevicePick(id: "hub-a:4"), DevicePick(slot: "hub-a", deviceId: 4))
    XCTAssertEqual(DevicePick(id: "a:b:4"), DevicePick(slot: "a:b", deviceId: 4), "the device id is the last part")
  }

  func testAnIdThatIsNotAPickIsNotOne() {
    for bad in ["4", ":4", "hub-a:", "hub-a:x", "hub-a:-1", ""] { XCTAssertNil(DevicePick(id: bad), bad) }
  }

  func testPicksOfTheSignedInHubResolveAndOthersAreCounted() {
    let resolved = DevicePicks.resolve(["hub-a:4", "hub-b:5", "garbage", "hub-a:6"], signedInSlot: "hub-a")
    XCTAssertEqual(resolved.deviceIds, [4, 6])
    XCTAssertEqual(resolved.foreign, 1)
    XCTAssertEqual(resolved.unreadable, 1)
  }

  func testNothingSignedInResolvesNothing() {
    let resolved = DevicePicks.resolve(["hub-a:4"], signedInSlot: nil)
    XCTAssertTrue(resolved.deviceIds.isEmpty)
    XCTAssertEqual(resolved.foreign, 1)
  }

  func testAConfigurationFromAnotherHubReadsNothingAndSaysSo() async {
    let source = CountingSource()
    let read = await DevicesTilesRead.read(picks: ["hub-a:4", "hub-a:5"], signedInSlot: "hub-b", source: source, log: log)
    XCTAssertTrue(source.asked.isEmpty, "a device id of another hub is never asked of this one")
    XCTAssertTrue(read.deviceIds.isEmpty)
    XCTAssertTrue(read.tiles.isEmpty)
    let line = lines().first { $0.message == "devices widget picks refused" }
    XCTAssertEqual(line?.level, "warn")
    XCTAssertEqual(line?.metadata?["foreign"], "2")
  }

  func testOnlyThePicksOfTheSignedInHubAreRead() async {
    let source = CountingSource()
    _ = await DevicesTilesRead.read(picks: ["hub-a:4", "hub-b:5"], signedInSlot: "hub-a", source: source, log: log)
    XCTAssertEqual(source.asked, [[4]])
  }

  func testNothingPickedReadsNothingAndLogsNothingRefused() async {
    let source = CountingSource()
    let read = await DevicesTilesRead.read(picks: [], signedInSlot: "hub-a", source: source, log: log)
    XCTAssertTrue(source.asked.isEmpty)
    XCTAssertTrue(read.deviceIds.isEmpty)
    XCTAssertNil(lines().first { $0.message == "devices widget picks refused" })
  }
}
