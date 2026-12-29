import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchContainersTests: XCTestCase {
  private func envelope(_ json: String) -> Data { Data(#"{"result":{"data":{"json":\#(json)}}}"#.utf8) }

  private func tile(_ id: Int) throws -> WatchTile {
    let json = """
      {"v":1,"ref":{"kind":"device","deviceId":\(id)},"authority":\(id),"kind":"light","name":"Dev \(id)","tone":"muted",
       "stateText":{"key":"s","params":{},"text":"Off"},"value":null,"guarded":false,
       "primary":{"id":"turnOn","label":{"key":"k","params":{},"text":"On"},"confirm":null,"needsInput":false,"local":false},
       "primaryGated":false}
      """
    let data = envelope(#"{"unchanged":false,"tiles":[\#(json)],"revision":"r"}"#)
    guard case .tiles(let list, _) = WatchTilesWire.decodeBatch(status: 200, data: data, expected: 1), let first = list[0]
    else { throw XCTSkip("fixture did not decode") }
    return first
  }

  private func pool(_ ids: [Int]) throws -> WatchTilePool {
    var pool = WatchTilePool()
    pool.apply(ids: ids, answer: .tiles(try ids.map { try tile($0) }, revision: nil))
    return pool
  }

  private let ac = WatchContainer(id: 100, primaryChildId: 11, childIds: [10, 11, 12])

  func testDecodeContainersAbsentIsEmptyAndPresentIsRead() {
    let absent = envelope(#"{"cameras":[],"devices":[1],"locations":[]}"#)
    guard case .sections(let none) = WatchTilesWire.decodeSections(status: 200, data: absent) else { return XCTFail() }
    XCTAssertEqual(none.containers, [])

    let present = envelope(
      #"{"cameras":[],"devices":[100],"locations":[],"containers":[{"id":100,"primaryChildId":11,"childIds":[10,11,12]},{"id":101,"primaryChildId":null,"childIds":[20]},{"bad":1}]}"#)
    guard case .sections(let sections) = WatchTilesWire.decodeSections(status: 200, data: present) else { return XCTFail() }
    XCTAssertEqual(
      sections.containers,
      [ac, WatchContainer(id: 101, primaryChildId: nil, childIds: [20])])
  }

  func testAChildOfAListedContainerNeverStaysInTheDevicesOrARoom() {
    let sections = WatchSections(
      cameras: [], devices: [100, 10, 5, 12], rooms: [WatchRoom(id: "k", name: "K", deviceIds: [11, 100, 6])],
      containers: [ac])
    XCTAssertEqual(sections.devices, [100, 5])
    XCTAssertEqual(sections.rooms.first?.deviceIds, [100, 6])
  }

  func testWithoutContainersNothingIsFiltered() {
    let sections = WatchSections(cameras: [], devices: [10, 5], rooms: [WatchRoom(id: "k", name: "K", deviceIds: [10])])
    XCTAssertEqual(sections.devices, [10, 5])
    XCTAssertEqual(sections.rooms.first?.deviceIds, [10])
  }

  func testWantedAsksForTheChildrenOfTheContainersToo() {
    let sections = WatchSections(cameras: [], devices: [100, 5], rooms: [], containers: [ac])
    XCTAssertEqual(WatchHomeRows.wanted(favourites: [], sections: sections), [100, 5, 11, 10, 12])
  }

  func testPageIsThePrimaryOnTopThenTheOtherChildrenOnce() throws {
    let page = WatchContainers.page(ac, pool: try pool([10, 11, 12]))
    XCTAssertEqual(page.primary?.name, "Dev 11")
    XCTAssertEqual(page.others.map(\.name), ["Dev 10", "Dev 12"])
  }

  func testPageWithoutAPrimaryChildIsToppedByTheParentsOwnTile() throws {
    // A camera with its accessories: the hub names no primary child, the camera stands in for itself.
    let camera = WatchContainer(id: 101, primaryChildId: nil, childIds: [10, 12])
    let page = WatchContainers.page(camera, pool: try pool([101, 10, 12]))
    XCTAssertEqual(page.primary?.name, "Dev 101")
    XCTAssertEqual(page.others.map(\.name), ["Dev 10", "Dev 12"])
    XCTAssertFalse(WatchContainers.answered(camera, pool: try pool([10, 12])))
    XCTAssertTrue(WatchContainers.answered(camera, pool: try pool([101, 10, 12])))
  }

  func testACameraThatIsAlsoAContainerStaysInTheCamerasAndIsAskedOnce() {
    let camera = WatchContainer(id: 101, primaryChildId: nil, childIds: [10, 12])
    let sections = WatchSections(cameras: [101], devices: [5], rooms: [], containers: [camera])
    XCTAssertEqual(sections.cameras, [101])
    XCTAssertEqual(WatchHomeRows.wanted(favourites: [], sections: sections), [101, 5, 10, 12])
  }

  func testPageWithItsNamedPrimaryMissingHasNoTopRow() throws {
    let missing = WatchContainers.page(ac, pool: try pool([10, 12]))
    XCTAssertNil(missing.primary)
    XCTAssertEqual(missing.others.map(\.name), ["Dev 10", "Dev 12"])
  }

  func testRouteOpensAContainerOrADevice() {
    XCTAssertEqual(WatchRoute.opening(100, containers: [ac]), .container(100))
    XCTAssertEqual(WatchRoute.opening(11, containers: [ac]), .device(11))
    XCTAssertEqual(WatchRoute.opening(5, containers: []), .device(5))
    XCTAssertEqual(WatchRoute.opening(11, containers: [ac], focus: .setpoint), .deviceFocused(11, focus: .setpoint))
    XCTAssertEqual(WatchRoute.opening(100, containers: [ac], focus: .setpoint), .container(100))
  }

  func testAContainerThatIsItsOwnPrimaryHasOnePage() {
    // The container's page draws its own detail (planning#1735): no route leads to a second page with the same content.
    let alone = WatchContainer(id: 100, primaryChildId: nil, childIds: [10])
    XCTAssertEqual(WatchContainers.topId(alone), 100)
    XCTAssertEqual(WatchRoute.opening(100, containers: [alone]), .container(100))
    XCTAssertEqual(WatchRoute.opening(100, containers: [alone], focus: .setpoint), .container(100))
  }

  private func standIn(child: Int, for container: Int) -> WatchTile {
    WatchTile(
      ref: .device(child), authority: child, kind: "climate", name: "AC", stateText: "Heating", value: nil, tone: .warning,
      guarded: false, primary: nil, primaryGated: false, secondary: [], choiceFrom: container)
  }

  func testThePageReadsTheDetailOfTheDeviceItsTopTileIs() throws {
    XCTAssertEqual(
      WatchContainers.detailTarget(of: try tile(100)), WatchDetailTarget(deviceId: 100, choiceFrom: nil))
    // A tile that stands in for the container: the child's detail, with the container's choice handed back.
    XCTAssertEqual(
      WatchContainers.detailTarget(of: standIn(child: 11, for: 100)), WatchDetailTarget(deviceId: 11, choiceFrom: 100))
  }

  func testTheChildTheTopStandsInForIsNotListedAgain() throws {
    var pool = try pool([100, 10, 11])
    pool.apply(ids: [100], answer: .tiles([standIn(child: 11, for: 100)], revision: nil))
    let page = WatchContainers.page(WatchContainer(id: 100, primaryChildId: nil, childIds: [10, 11]), pool: pool)
    XCTAssertEqual(page.others.map(\.name), ["Dev 10"])
  }

  func testTheContainerHeroKeepsTheExtrasOfARow() {
    let climate = WatchTile(
      ref: .device(11), authority: 11, kind: "climate", name: "AC", stateText: "Heating", value: nil, tone: .warning,
      guarded: false, primary: WatchTileAction(id: "turnOff", label: "Off", confirm: nil, needsInput: false, local: false),
      primaryGated: false,
      secondary: [
        .modes(current: "heat", options: [WatchTileModeOption(value: "heat", label: "Heat"), WatchTileModeOption(value: "cool", label: "Cool")]),
        .setpoint(value: 21, unit: "°C", min: 16, max: 30, step: 0.5),
      ])
    // A container page holds the detail itself: a mode and the setpoint opener (it scrolls there) are offered, as on a list row.
    XCTAssertEqual(climate.extras(canOpenDetail: true).map(\.id), ["setMode:cool", "openDetail:setpoint"])
    // The detail page's own hero opens nothing further.
    XCTAssertEqual(climate.extras(canOpenDetail: false).map(\.id), ["setMode:cool"])
  }

  func testAnsweredCountsThePrimaryAndEveryChild() throws {
    XCTAssertTrue(WatchContainers.answered(ac, pool: try pool([10, 11, 12])))
    XCTAssertFalse(WatchContainers.answered(ac, pool: try pool([10, 11])))
  }
}
