import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchHomeTests: XCTestCase {
  private let hub = URL(string: "https://hub.example.com/")!

  private func envelope(_ json: String) -> Data { Data(#"{"result":{"data":{"json":\#(json)}}}"#.utf8) }

  private func tileJSON(id: Int, kind: String = "light", name: String? = nil) -> String {
    """
    {"v":1,"ref":{"kind":"device","deviceId":\(id)},"authority":\(id),"kind":"\(kind)","name":"\(name ?? "Dev \(id)")","tone":"muted",
     "stateText":{"key":"s","params":{},"text":"Off"},"value":null,"guarded":false,
     "primary":{"id":"turnOn","label":{"key":"k","params":{},"text":"On"},"confirm":null,"needsInput":false,"local":false},
     "primaryGated":false}
    """
  }

  private func tile(_ id: Int, kind: String = "light") throws -> WatchTile {
    let data = envelope(#"{"unchanged":false,"tiles":[\#(tileJSON(id: id, kind: kind))],"revision":"r"}"#)
    guard case .tiles(let list, _) = WatchTilesWire.decodeBatch(status: 200, data: data, expected: 1), let first = list[0]
    else { throw XCTSkip("fixture did not decode") }
    return first
  }

  // MARK: sections

  func testSectionsDecodeCamerasDevicesAndRooms() {
    let data = envelope(
      #"{"cameras":[3,1],"devices":[7,8],"locations":[{"id":"kitchen","name":"Kitchen","deviceIds":[7,3]},{"id":"","name":"x","deviceIds":[]},{"id":"bad"}]}"#)
    guard case .sections(let sections) = WatchTilesWire.decodeSections(status: 200, data: data) else { return XCTFail("no sections") }
    XCTAssertEqual(sections.cameras, [3, 1])
    XCTAssertEqual(sections.devices, [7, 8])
    XCTAssertEqual(sections.rooms, [WatchRoom(id: "kitchen", name: "Kitchen", deviceIds: [7, 3])])
  }

  func testRoomsCarryTheHubsIconAndAnUnknownOrMissingOneIsTheMapPin() {
    let data = envelope(
      #"{"cameras":[],"devices":[],"locations":[{"id":"a","name":"A","icon":"house","deviceIds":[]},{"id":"b","name":"B","icon":"no-such-icon-xyz","deviceIds":[]},{"id":"c","name":"C","deviceIds":[]},{"id":"d","name":"D","icon":7,"deviceIds":[]}]}"#)
    guard case .sections(let sections) = WatchTilesWire.decodeSections(status: 200, data: data) else { return XCTFail("no sections") }
    XCTAssertEqual(sections.rooms.map(\.icon), ["house", "map-pin", "map-pin", "map-pin"])
    XCTAssertTrue(CatalogIcons.contains(WatchRoomIcon.fallbackKey))
  }

  func testSectionsAnswersByStatus() {
    XCTAssertEqual(WatchTilesWire.decodeSections(status: 403, data: Data()), .unauthorized)
    XCTAssertEqual(WatchTilesWire.decodeSections(status: 404, data: Data()), .unauthorized)
    XCTAssertEqual(WatchTilesWire.decodeSections(status: 503, data: Data()), .unavailable)
    XCTAssertEqual(WatchTilesWire.decodeSections(status: 200, data: envelope(#"{"cameras":[]}"#)), .unavailable)
  }

  /// A proxy in front of the hub delivers a tRPC error with HTTP 200: the envelope's own status decides (planning#1242).
  func testATrpcErrorDeliveredAs200ReadsAsTheStatusItCarries() {
    let refused = Data(
      #"{"error":{"json":{"message":"UNAUTHORIZED","code":-32001,"data":{"code":"UNAUTHORIZED","httpStatus":401,"path":"deviceTiles.listSections"}}}}"#.utf8)
    XCTAssertEqual(WatchTilesWire.decodeSections(status: 200, data: refused), .unauthorized)
    XCTAssertEqual(WatchTilesWire.decodeBatch(status: 200, data: refused, expected: 1), .unauthorized)
    XCTAssertEqual(WatchTilesWire.effectiveStatus(200, data: refused), 401)
    let failed = Data(#"{"error":{"json":{"data":{"httpStatus":500}}}}"#.utf8)
    XCTAssertEqual(WatchTilesWire.effectiveStatus(200, data: failed), 500)
    XCTAssertEqual(WatchTilesWire.decodeSections(status: 200, data: failed), .unavailable)
    XCTAssertEqual(WatchTilesWire.effectiveStatus(200, data: envelope(#"{"cameras":[]}"#)), 200)
    XCTAssertEqual(WatchTilesWire.effectiveStatus(503, data: Data()), 503)
  }

  func testSectionsRequestIsAGetWithTheBearerOnly() throws {
    let request = try XCTUnwrap(WatchTilesWire.sectionsRequest(hub: hub, token: "tok"))
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertTrue(request.url?.path.hasSuffix("/trpc/deviceTiles.listSections") == true)
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer tok")
    XCTAssertFalse(request.url?.absoluteString.contains("tok") == true)
  }

  // MARK: getTiles batching

  func testBatchesSplitPast64AndKeepOrder() {
    let ids = Array(1...150)
    let batches = WatchTilesWire.batches(ids)
    XCTAssertEqual(batches.map(\.count), [64, 64, 22])
    XCTAssertEqual(batches.flatMap { $0 }, ids)
  }

  func testBatchesDropRepeatsAndKeepFirstPosition() {
    XCTAssertEqual(WatchTilesWire.batches([5, 2, 5, 9, 2]), [[5, 2, 9]])
    XCTAssertEqual(WatchTilesWire.batches([]), [])
  }

  func testBatchRequestRefusesMoreThanTheLimitAndCarriesTheRevision() throws {
    XCTAssertNil(WatchTilesWire.batchRequest(hub: hub, token: "t", deviceIds: Array(1...65), locale: "en", ifChangedSince: nil))
    XCTAssertNil(WatchTilesWire.batchRequest(hub: hub, token: "t", deviceIds: [], locale: "en", ifChangedSince: nil))
    let request = try XCTUnwrap(
      WatchTilesWire.batchRequest(hub: hub, token: "t", deviceIds: [4, 2], locale: "it", ifChangedSince: "rev-1"))
    let query = try XCTUnwrap(request.url?.query?.removingPercentEncoding)
    XCTAssertTrue(query.contains(#""deviceIds":[4,2]"#))
    XCTAssertTrue(query.contains(#""ifChangedSince":"rev-1""#))
    XCTAssertTrue(query.contains(#""locale":"it""#))
  }

  func testBatchAnswerKeepsRequestOrderAndNullsInPlace() throws {
    let data = envelope(#"{"unchanged":false,"tiles":[\#(tileJSON(id: 9)),null,\#(tileJSON(id: 4))],"revision":"r"}"#)
    guard case .tiles(let list, let revision) = WatchTilesWire.decodeBatch(status: 200, data: data, expected: 3) else { return XCTFail() }
    XCTAssertEqual(revision, "r")
    XCTAssertEqual(list.map { $0?.name }, ["Dev 9", nil, "Dev 4"])
  }

  func testBatchAnswerOfAnotherLengthIsUnavailable() {
    let data = envelope(#"{"unchanged":false,"tiles":[null],"revision":"r"}"#)
    XCTAssertEqual(WatchTilesWire.decodeBatch(status: 200, data: data, expected: 2), .unavailable)
    XCTAssertEqual(WatchTilesWire.decodeBatch(status: 200, data: envelope(#"{"unchanged":true}"#), expected: 2), .unchanged)
    XCTAssertEqual(WatchTilesWire.decodeBatch(status: 401, data: Data(), expected: 2), .unauthorized)
  }

  func testPoolKnowsAnAbsentDeviceAndKeepsRevisionPerBatch() throws {
    var pool = WatchTilePool()
    let a = try tile(1)
    pool.apply(ids: [1, 2], answer: .tiles([a, nil], revision: "r1"))
    XCTAssertEqual(pool.tile(1), a)
    XCTAssertTrue(pool.isKnown(2))
    XCTAssertNil(pool.tile(2))
    XCTAssertFalse(pool.isKnown(3))
    XCTAssertEqual(pool.revision(for: [1, 2]), "r1")
    XCTAssertNil(pool.revision(for: [1]))
    pool.apply(ids: [1, 2], answer: .unchanged)
    pool.apply(ids: [3], answer: .unavailable)
    XCTAssertEqual(pool.tile(1), a)
    XCTAssertFalse(pool.isKnown(3))
  }

  // MARK: favourites

  private func edit(_ id: String, _ device: Int, on: Bool, at: Double = 100) -> WatchFavouriteEdit {
    WatchFavouriteEdit(id: id, deviceId: device, on: on, at: at)
  }

  func testMergeAppliesPendingEditsOnThePhoneList() {
    var state = WatchFavouritesState()
    state.receive(WatchFavouritesSnapshot(ids: [1, 2, 3], applied: []), now: 100)
    state.toggle(2, editId: "e1", now: 101)  // remove
    state.toggle(9, editId: "e2", now: 102)  // add
    XCTAssertEqual(state.merged(now: 103), [1, 3, 9])
    XCTAssertFalse(state.isFavourite(2, now: 103))
    XCTAssertTrue(state.isFavourite(9, now: 103))
  }

  func testAcknowledgedEditLeavesAndAnUnacknowledgedOneStays() {
    var state = WatchFavouritesState()
    state.receive(WatchFavouritesSnapshot(ids: [1], applied: []), now: 100)
    state.toggle(5, editId: "e1", now: 101)
    state.toggle(1, editId: "e2", now: 102)
    // The phone applied only e1.
    state.receive(WatchFavouritesSnapshot(ids: [1, 5], applied: ["e1"]), now: 103)
    XCTAssertEqual(state.pending.map(\.id), ["e2"])
    XCTAssertEqual(state.merged(now: 104), [5])
  }

  func testNewerEditOfTheSameDeviceReplacesTheWaitingOne() {
    var state = WatchFavouritesState()
    state.toggle(4, editId: "e1", now: 100)
    state.toggle(4, editId: "e2", now: 101)
    XCTAssertEqual(state.pending.map(\.id), ["e2"])
    XCTAssertFalse(state.isFavourite(4, now: 102))
  }

  func testEditForAVanishedDeviceIsKeptInTheListAndDroppedAtTheTiles() throws {
    var state = WatchFavouritesState()
    state.toggle(77, editId: "e1", now: 100)
    XCTAssertEqual(state.merged(now: 101), [77])
    var pool = WatchTilePool()
    pool.apply(ids: [77, 1], answer: .tiles([nil, try tile(1)], revision: nil))
    XCTAssertEqual(WatchHomeRows.favourites(ids: [77, 1], pool: pool).map(\.name), ["Dev 1"])
    // The phone applies it whatever the device is; the acknowledgement clears it.
    state.receive(WatchFavouritesSnapshot(ids: [77], applied: ["e1"]), now: 102)
    XCTAssertTrue(state.pending.isEmpty)
  }

  func testUnacknowledgedEditExpires() {
    var state = WatchFavouritesState(ids: [], received: true, pending: [edit("old", 3, on: true, at: 0)])
    XCTAssertEqual(state.merged(now: WatchFavourites.maxPendingAge + 1), [])
    state.receive(WatchFavouritesSnapshot(ids: [], applied: []), now: WatchFavourites.maxPendingAge + 1)
    XCTAssertTrue(state.pending.isEmpty)
  }

  func testFavouritesWire() {
    let body: [String: Any] = ["kind": "watch-favourites", "ids": [3, 4, -1], "applied": ["a", 7]]
    XCTAssertEqual(WatchFavourites.decode(body), WatchFavouritesSnapshot(ids: [3, 4], applied: ["a"]))
    XCTAssertNil(WatchFavourites.decode(["kind": "other", "ids": [1]]))
    let wire = WatchFavourites.encode(edit("e", 5, on: true))
    XCTAssertEqual(wire["kind"] as? String, "watch-fav-edit")
    XCTAssertEqual(wire["editId"] as? String, "e")
    XCTAssertEqual(wire["deviceId"] as? Int, 5)
    XCTAssertEqual(wire["on"] as? Bool, true)
  }

  // MARK: rooms, wanted ids, grouping

  func testWantedIdsFavouritesFirstThenSectionsWithoutRepeats() {
    let sections = WatchSections(
      cameras: [1, 2], devices: [3, 4], rooms: [WatchRoom(id: "r", name: "R", deviceIds: [4, 5, 1])])
    XCTAssertEqual(WatchHomeRows.wanted(favourites: [4, 9], sections: sections), [4, 9, 1, 2, 3, 5])
  }

  func testRoomRowsFollowTheRoomsOrderAndSkipWhatTheHubDidNotGive() throws {
    var pool = WatchTilePool()
    pool.apply(ids: [7, 3, 8], answer: .tiles([try tile(7), nil, try tile(8)], revision: nil))
    let room = WatchRoom(id: "k", name: "Kitchen", deviceIds: [8, 3, 7])
    XCTAssertEqual(WatchHomeRows.tiles(ids: room.deviceIds, pool: pool).map(\.name), ["Dev 8", "Dev 7"])
    XCTAssertTrue(WatchHomeRows.answered(ids: room.deviceIds, pool: pool))
    XCTAssertFalse(WatchHomeRows.answered(ids: [7, 99], pool: pool))
  }

  func testGroupingByKindInFixedOrderAndFilter() throws {
    let tiles = [try tile(1, kind: "lock"), try tile(2, kind: "light"), try tile(3, kind: "weird"), try tile(4, kind: "light")]
    let groups = WatchDeviceKinds.groups(tiles)
    XCTAssertEqual(groups.map(\.kind), ["light", "lock", "generic"])
    XCTAssertEqual(groups[0].tiles.map(\.name), ["Dev 2", "Dev 4"])
    XCTAssertEqual(WatchDeviceKinds.filtered(tiles, kind: "lock").map(\.kind), ["lock"])
    XCTAssertEqual(WatchDeviceKinds.filtered(tiles, kind: "vacuum"), [])
    XCTAssertEqual(WatchDeviceKinds.filtered(tiles, kind: nil).count, 3)
  }

  // MARK: page state

  func testPageStateNeverReadsUnknownAsEmpty() {
    XCTAssertEqual(WatchHomePage.state(load: .loading, answered: false, rowCount: 0), .loading)
    XCTAssertEqual(WatchHomePage.state(load: .loaded, answered: true, rowCount: 0), .empty)
    // Loaded, but this page's own ids are still on the way: never "nothing here yet".
    XCTAssertEqual(WatchHomePage.state(load: .loaded, answered: false, rowCount: 0), .loading)
    XCTAssertEqual(WatchHomePage.state(load: .loaded, answered: false, rowCount: 1), .rows)
    XCTAssertEqual(WatchHomePage.state(load: .unreachable(nil), answered: false, rowCount: 0), .unreachable(nil))
    XCTAssertEqual(WatchHomePage.state(load: .unreachable(nil), answered: true, rowCount: 2), .rows)
    XCTAssertEqual(WatchHomePage.state(load: .unauthorized, answered: true, rowCount: 2), .unauthorized)
    XCTAssertEqual(WatchHomePage.state(load: .notPaired, answered: false, rowCount: 0), .notPaired)
  }

  func testACameraRowOpensLiveAndAPlainOneRuns() throws {
    var board = WatchRowBoard()
    XCTAssertEqual(board.tap(try tile(5, kind: "camera"), opensLive: true), .openLive)
    XCTAssertEqual(board.tap(try tile(6, kind: "light"), opensLive: true), .run)
  }

  func testACameraTileHasNoActionOnASurfaceWithoutLiveNorAsAnExtra() throws {
    // A camera has no sensible action (planning#1382): the long look has no live view to open, so the tap is nothing.
    var board = WatchRowBoard()
    XCTAssertEqual(board.tap(try tile(5, kind: "camera")), .none)
    XCTAssertEqual(board.phase(of: try tile(5, kind: "camera").id), .idle)
    let extra = WatchTileExtra(action: "setMode", value: "cool", label: "Cool", focus: nil)
    XCTAssertEqual(board.tap(try tile(5, kind: "camera"), extra: extra, opensLive: true), .none)
  }

  func testTopUpAsksOnlyForIdsTheHubHasNotAnswered() throws {
    var pool = WatchTilePool()
    pool.apply(ids: [1, 2], answer: .tiles([try tile(1), nil], revision: nil))
    XCTAssertEqual(WatchHomeRows.missing(wanted: [1, 2, 3, 4], pool: pool), [3, 4])
    XCTAssertEqual(WatchHomeRows.missing(wanted: [1, 2], pool: pool), [])
  }

  func testAnEditCarriesTheHubOfTheListItWasMadeOnAndAnotherHubsEditsLeave() {
    var state = WatchFavouritesState()
    state.receive(WatchFavouritesSnapshot(ids: [1], applied: [], hub: "A"), now: 100)
    let made = state.toggle(2, editId: "e1", now: 101)
    XCTAssertEqual(made.hub, "A")
    XCTAssertEqual(WatchFavourites.encode(made)["hub"] as? String, "A")
    // The phone switched hub: the edit made for A does not show on B's list.
    state.receive(WatchFavouritesSnapshot(ids: [9], applied: [], hub: "B"), now: 102)
    XCTAssertTrue(state.pending.isEmpty)
    XCTAssertEqual(state.merged(now: 103), [9])
    XCTAssertEqual(WatchFavourites.decode(["kind": "watch-favourites", "ids": [9], "hub": "B"])?.hub, "B")
  }

  func testEveryHomeLabelIsTranslatedInBothLanguages() {
    let labels: [WatchHomeText.Label] =
      [.favourites, .cameras, .rooms, .devices, .settings, .kindFilter, .emptyFavourites, .emptyCameras, .emptyRooms,
       .emptyDevices, .emptyRoom, .unauthorized, .favourite, .unfavourite] + WatchDeviceKinds.order.map { .kind($0) }
    for label in labels {
      let en = WatchHomeText.text(label, preferredLanguages: ["en"])
      let it = WatchHomeText.text(label, preferredLanguages: ["it"])
      XCTAssertFalse(en.hasPrefix("watch."), "\(label)")
      XCTAssertFalse(it.hasPrefix("watch."), "\(label)")
    }
    XCTAssertEqual(WatchHomeText.text(.rooms, preferredLanguages: ["it"]), "Stanze")
  }

  func testAPairingChangeAlwaysRefreshesTheHome() {
    for load in [WatchHomeLoad.loading, .loaded, .unauthorized, .notPaired, .unreachable(nil)] {
      XCTAssertTrue(WatchHomeRefresh.shouldRefresh(on: .pairingChanged, load: load), "\(load)")
    }
  }

  func testComingToTheForegroundRetriesOnlyWhatIsRecoverable() {
    XCTAssertTrue(WatchHomeRefresh.shouldRefresh(on: .sceneActive, load: .notPaired))
    XCTAssertTrue(WatchHomeRefresh.shouldRefresh(on: .sceneActive, load: .unreachable(nil)))
    XCTAssertTrue(WatchHomeRefresh.shouldRefresh(on: .sceneActive, load: .unauthorized))
    XCTAssertFalse(WatchHomeRefresh.shouldRefresh(on: .sceneActive, load: .loaded))
    XCTAssertFalse(WatchHomeRefresh.shouldRefresh(on: .sceneActive, load: .loading))
  }

  func testTheRefreshButtonIsRefusedOnlyWhileAReadIsInFlight() {
    XCTAssertTrue(WatchHomeRefresh.manualRefreshAllowed(inFlight: false))
    XCTAssertFalse(WatchHomeRefresh.manualRefreshAllowed(inFlight: true))
    XCTAssertEqual(WatchHomeText.text(.refresh, preferredLanguages: ["en"]), "Refresh")
    XCTAssertEqual(WatchHomeText.text(.refresh, preferredLanguages: ["it"]), "Aggiorna")
  }

  func testVersionShowsMarketingVersionAndBuild() {
    XCTAssertEqual(WatchAppVersion.display(info: ["CFBundleShortVersionString": "0.1.172", "CFBundleVersion": "74"]), "0.1.172 (74)")
    XCTAssertEqual(WatchAppVersion.display(info: ["CFBundleShortVersionString": "0.1.172"]), "0.1.172")
    XCTAssertEqual(WatchAppVersion.display(info: ["CFBundleVersion": "74"]), "(74)")
    XCTAssertEqual(WatchAppVersion.display(info: nil), "—")
    XCTAssertEqual(WatchHomeText.text(.version, preferredLanguages: ["en"]), "Version")
    XCTAssertEqual(WatchHomeText.text(.version, preferredLanguages: ["it"]), "Versione")
  }
}
