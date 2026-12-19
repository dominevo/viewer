import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchComplicationsTests: XCTestCase {
  private func tile(_ id: Int, kind: String = "lock", state: String = "Locked", value: String? = nil, tone: WatchTileTone = .success)
    -> WatchTile
  {
    WatchTile(
      ref: .device(id), authority: id, kind: kind, name: "Dev \(id)", stateText: state, value: value, tone: tone,
      guarded: false, primary: nil, primaryGated: false)
  }

  private func entry(_ id: Int = 1, kind: String = "lock", state: String = "Locked", value: String? = nil, readAt: Double = 1000)
    -> WatchDeviceSnapshot
  {
    WatchDeviceSnapshot(deviceId: id, kind: kind, name: "Dev \(id)", stateText: state, value: value, tone: "success", icon: kind == "camera" ? "video" : kind, readAt: readAt)
  }

  // MARK: deep link

  func testDeepLinkRoundTrips() {
    XCTAssertEqual(WatchDeepLink.parse(WatchDeepLink.url(for: .device(42))), .device(42))
    XCTAssertEqual(WatchDeepLink.parse(WatchDeepLink.url(for: .home)), .home)
  }

  func testDeepLinkOfAnotherSchemeIsNotOurs() {
    XCTAssertNil(WatchDeepLink.parse(URL(string: "https://device/4")!))
  }

  func testMalformedDeviceLinkReadsAsHome() {
    for raw in ["dominevo-watch://device/abc", "dominevo-watch://device/0", "dominevo-watch://device/1/2", "dominevo-watch://device", "dominevo-watch://other/3"] {
      XCTAssertEqual(WatchDeepLink.parse(URL(string: raw)!), .home, raw)
    }
  }

  func testTapChoosesTheLink() {
    XCTAssertEqual(WatchDeepLink.url(tap: .openDevice, deviceId: 7), WatchDeepLink.url(for: .device(7)))
    XCTAssertEqual(WatchDeepLink.url(tap: .openApp, deviceId: 7), WatchDeepLink.url(for: .home))
    XCTAssertEqual(WatchDeepLink.url(tap: .openDevice, deviceId: nil), WatchDeepLink.url(for: .home))
  }

  func testLinkResolutionWaitsForTheFirstReadThenLandsOnTheHome() {
    var pool = WatchTilePool()
    XCTAssertEqual(WatchDeepLink.resolve(.device(5), pool: pool, load: .loading), .pending)
    XCTAssertEqual(WatchDeepLink.resolve(.device(5), pool: pool, load: .unreachable(nil)), .home)
    // Loaded but the tile is not there: a top-up may be in flight, so it waits, boundedly.
    XCTAssertEqual(WatchDeepLink.resolve(.device(5), pool: pool, load: .loaded, waited: 1), .pending)
    XCTAssertEqual(WatchDeepLink.resolve(.device(5), pool: pool, load: .loaded, waited: WatchDeepLink.loadedGrace), .home)
    pool.apply(ids: [5, 6], answer: .tiles([tile(5), nil], revision: "r"))
    XCTAssertEqual(WatchDeepLink.resolve(.device(5), pool: pool, load: .loaded), .open(5))
    // The hub answered nothing for 6: a device it does not show lands on the home, never waits.
    XCTAssertEqual(WatchDeepLink.resolve(.device(6), pool: pool, load: .loading), .home)
    XCTAssertEqual(WatchDeepLink.resolve(.home, pool: pool, load: .loading), .home)
  }

  // MARK: staleness and look

  func testFreshStateIsDrawnWithTheHubsWords() {
    let look = WatchComplicationLook.make(entry: entry(readAt: 1000), now: 1100, lastReadFailed: false, preferredLanguages: ["en"])
    XCTAssertFalse(look.unknown)
    XCTAssertEqual(look.stateLine, "Locked")
    XCTAssertEqual(look.tone, .success)
    XCTAssertEqual(look.icon, "lock")
  }

  func testOldStateIsUnknownNeutral() {
    let now = 1000 + WatchComplicationFreshness.maxAge + 1
    let look = WatchComplicationLook.make(entry: entry(readAt: 1000), now: now, lastReadFailed: false, preferredLanguages: ["en"])
    XCTAssertTrue(look.unknown)
    XCTAssertEqual(look.stateLine, "Unknown")
    XCTAssertEqual(look.tone, .muted)
    XCTAssertEqual(look.title, "Dev 1")
  }

  func testAFailedReadShortensTheTrust() {
    let now = 1000 + WatchComplicationFreshness.maxAgeAfterFailure + 1
    XCTAssertFalse(WatchComplicationLook.make(entry: entry(), now: now, lastReadFailed: false, preferredLanguages: ["en"]).unknown)
    XCTAssertTrue(WatchComplicationLook.make(entry: entry(), now: now, lastReadFailed: true, preferredLanguages: ["en"]).unknown)
  }

  func testNoEntryIsUnknownAndItalianFollowsTheLanguage() {
    let look = WatchComplicationLook.make(entry: nil, now: 5, lastReadFailed: false, preferredLanguages: ["it-IT"])
    XCTAssertTrue(look.unknown)
    XCTAssertEqual(look.stateLine, "Sconosciuto")
  }

  func testCameraIsNameAndIconOnlyAndNeverUnknown() {
    let camera = entry(3, kind: "camera", state: "Online", readAt: 0)
    let look = WatchComplicationLook.make(entry: camera, now: 99_999_999, lastReadFailed: true, preferredLanguages: ["en"])
    XCTAssertFalse(look.unknown)
    XCTAssertEqual(look.stateLine, "")
    XCTAssertEqual(look.icon, "video")
  }

  func testMeasurementDrawsItsValueAndOthersJoinValue() {
    XCTAssertEqual(
      WatchComplicationLook.make(entry: entry(kind: "sensor-measurement", state: "Normal", value: "21.5 °C"), now: 1001, lastReadFailed: false).stateLine,
      "21.5 °C")
    XCTAssertEqual(
      WatchComplicationLook.make(entry: entry(kind: "cover", state: "Open", value: "40%"), now: 1001, lastReadFailed: false).stateLine,
      "Open · 40%")
  }

  func testEntryDatesIncludeTheMomentItGoesStale() {
    XCTAssertEqual(WatchComplicationTimeline.entryDates(readAt: 100, now: 150, lastReadFailed: false), [150, 100 + WatchComplicationFreshness.maxAge])
    XCTAssertEqual(WatchComplicationTimeline.entryDates(readAt: 0, now: 99_999, lastReadFailed: false), [99_999])
    XCTAssertEqual(WatchComplicationTimeline.entryDates(readAt: nil, now: 7, lastReadFailed: false), [7])
  }

  // MARK: snapshot

  func testApplyReportsOnlyAChangeOfWhatIsDrawn() {
    var snapshot = WatchComplicationSnapshot()
    XCTAssertTrue(snapshot.apply(ids: [1], tiles: [tile(1)], now: 10))
    // Same facts read again: the time moves, nothing to redraw.
    XCTAssertFalse(snapshot.apply(ids: [1], tiles: [tile(1)], now: 20))
    XCTAssertEqual(snapshot.device(1)?.readAt, 20)
    XCTAssertTrue(snapshot.apply(ids: [1], tiles: [tile(1, state: "Unlocked", tone: .warning)], now: 30))
    XCTAssertEqual(snapshot.device(1)?.stateText, "Unlocked")
  }

  func testSnapshotRoundTripsTheIconKeyAndAnOldOneDrawsTheNeutralCircle() throws {
    let lock = WatchTile(
      ref: .device(1), authority: 1, kind: "lock", name: "Dev 1", stateText: "Locked", value: nil, tone: .success,
      guarded: false, primary: nil, primaryGated: false, icon: "lock")
    var snapshot = WatchComplicationSnapshot()
    XCTAssertTrue(snapshot.apply(ids: [1], tiles: [lock], now: 10))
    let decoded = try JSONDecoder().decode(WatchComplicationSnapshot.self, from: JSONEncoder().encode(snapshot))
    XCTAssertEqual(decoded.device(1)?.icon, "lock")
    XCTAssertEqual(WatchComplicationLook.make(entry: decoded.device(1), now: 20, lastReadFailed: false).icon, "lock")
    // A change of icon alone is a redraw.
    let swapped = WatchTile(
      ref: .device(1), authority: 1, kind: "lock", name: "Dev 1", stateText: "Locked", value: nil, tone: .success,
      guarded: false, primary: nil, primaryGated: false, icon: "key")
    XCTAssertTrue(snapshot.apply(ids: [1], tiles: [swapped], now: 30))
    let old = try JSONDecoder().decode(
      WatchDeviceSnapshot.self,
      from: Data(#"{"deviceId":1,"kind":"lock","name":"x","stateText":"s","tone":"success","readAt":1}"#.utf8))
    XCTAssertNil(old.icon)
    XCTAssertEqual(WatchComplicationLook.make(entry: old, now: 2, lastReadFailed: false).icon, ControlIcon.neutralKey)
  }

  func testAnAbsentTileRemovesTheDeviceAndAnActionTileIsIgnored() {
    var snapshot = WatchComplicationSnapshot()
    snapshot.apply(ids: [1, 2], tiles: [tile(1), tile(2)], now: 10)
    XCTAssertTrue(snapshot.apply(ids: [1], tiles: [nil], now: 20))
    XCTAssertNil(snapshot.device(1))
    XCTAssertNotNil(snapshot.device(2))
    let action = WatchTile(
      ref: .action("a"), authority: 2, kind: "action", name: "A", stateText: "", value: nil, tone: .muted, guarded: false,
      primary: nil, primaryGated: false)
    XCTAssertFalse(snapshot.apply(ids: [9], tiles: [action], now: 30))
    XCTAssertNil(snapshot.device(9))
  }

  func testTouchConfirmsHeldStatesWithoutChangingThem() {
    var snapshot = WatchComplicationSnapshot()
    snapshot.apply(ids: [1, 2], tiles: [tile(1), tile(2)], now: 10)
    snapshot.touch(ids: [1], now: 500)
    XCTAssertEqual(snapshot.device(1)?.readAt, 500)
    XCTAssertEqual(snapshot.device(2)?.readAt, 10)
  }

  func testTheSnapshotKeepsTheMostRecentlyReadWhenFull() {
    var snapshot = WatchComplicationSnapshot()
    let total = WatchComplicationSnapshot.maxDevices + 5
    for id in 1...total { snapshot.apply(ids: [id], tiles: [tile(id)], now: Double(id)) }
    XCTAssertEqual(snapshot.devices.count, WatchComplicationSnapshot.maxDevices)
    XCTAssertNil(snapshot.device(1))
    XCTAssertNotNil(snapshot.device(total))
  }

  func testStoreRoundTripsAndATornOrForeignFileIsEmpty() throws {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: dir) }
    let store = WatchComplicationStore(directory: dir)
    XCTAssertEqual(store.load(), WatchComplicationSnapshot())
    store.update { $0.apply(ids: [1], tiles: [tile(1)], now: 10); $0.setFavourites([1]) }
    // A later writer edits the latest file, not an older copy.
    store.update { $0.setListed([1, 2]) }
    let loaded = store.load()
    XCTAssertEqual(loaded.device(1)?.name, "Dev 1")
    XCTAssertEqual(loaded.favourites, [1])
    XCTAssertEqual(loaded.listed, [1, 2])
    try Data("{".utf8).write(to: dir.appendingPathComponent(WatchComplicationStore.fileName))
    XCTAssertEqual(store.load(), WatchComplicationSnapshot())
    try Data(#"{"v":99,"devices":[],"favourites":[],"listed":[]}"#.utf8).write(to: dir.appendingPathComponent(WatchComplicationStore.fileName))
    XCTAssertEqual(store.load(), WatchComplicationSnapshot())
  }

  // MARK: picker

  func testPickerListsFavouritesThenListedThenTheRestOnce() {
    var snapshot = WatchComplicationSnapshot()
    snapshot.apply(ids: [1, 2, 3, 4, 5], tiles: [1, 2, 3, 4, 5].map { tile($0) }, now: 10)
    snapshot.setFavourites([4, 2, 99])
    snapshot.setListed([1, 2, 3, 4])
    XCTAssertEqual(WatchComplicationPicker.order(snapshot).map(\.deviceId), [4, 2, 1, 3, 5])
    XCTAssertEqual(WatchComplicationPicker.suggestions(snapshot, limit: 1).map(\.deviceId), [4])
  }
}
