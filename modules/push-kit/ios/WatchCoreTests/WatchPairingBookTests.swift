import XCTest

@testable import WatchCore

private final class MemoryVault: WatchPairingVault {
  var items: [String: Data] = [:]
  var reads: [String] = []
  func read(_ account: String) -> Data? {
    reads.append(account)
    return items[account]
  }
  func write(_ data: Data, account: String) -> Bool {
    items[account] = data
    return true
  }
  func remove(_ account: String) { items[account] = nil }
}

final class WatchPairingBookTests: XCTestCase {
  private func record(_ hubId: String, name: String = "", base: String, token: String, phoneKey: String? = nil) -> WatchPairingRecord {
    WatchPairingRecord(
      deviceId: 101, hubId: hubId, hubName: name, hubBase: base, mediaBase: WatchMediaBase(public: nil, local: nil),
      credential: WatchCredential(token: token, expiresAt: 9_000, refreshAfter: 8_000), phoneKey: phoneKey)
  }

  private var hubA: WatchPairingRecord { record("hub-a", name: "Hub A", base: "https://10.0.0.1", token: "token-a", phoneKey: "srv-a") }
  private var hubB: WatchPairingRecord { record("hub-b", name: "", base: "https://10.0.0.2:8443", token: "token-b", phoneKey: "srv-b") }

  func testThePairingOfASecondHubKeepsTheFirstAndDoesNotSwitch() {
    var book = WatchPairingBook()
    book.add(hubA)
    XCTAssertEqual(book.activeHubId, "hub-a")
    book.add(hubB)
    XCTAssertEqual(book.records.map(\.hubId), ["hub-a", "hub-b"])
    XCTAssertEqual(book.activeHubId, "hub-a")
    // Pairing a hub again refreshes its record in place.
    book.add(record("hub-a", name: "Hub A", base: "https://10.0.0.1", token: "token-a2"))
    XCTAssertEqual(book.records.count, 2)
    XCTAssertEqual(book.record(hubId: "hub-a")?.credential.token, "token-a2")
    XCTAssertEqual(book.activeHubId, "hub-a")
  }

  func testOnlyTheActiveCredentialIsWhatACallReads() {
    var book = WatchPairingBook(records: [hubA, hubB])
    XCTAssertEqual(book.record(for: .active)?.credential.token, "token-a")
    XCTAssertTrue(book.select(hubId: "hub-b"))
    XCTAssertEqual(book.record(for: .active)?.credential.token, "token-b")
    XCTAssertEqual(book.active?.credential.token, "token-b")
    XCTAssertFalse(book.select(hubId: "hub-z"))
    XCTAssertEqual(book.activeHubId, "hub-b")
    XCTAssertNil(book.record(for: .none))
  }

  func testRemovingTheActiveHubMakesTheFirstRemainingActiveElseUnpaired() {
    var book = WatchPairingBook(records: [hubA, hubB], activeHubId: "hub-b")
    book.remove(hubId: "hub-b")
    XCTAssertEqual(book.activeHubId, "hub-a")
    book.remove(hubId: "hub-a")
    XCTAssertNil(book.active)
    XCTAssertTrue(book.isEmpty)
    // A hub that is not the active one leaves the active one alone.
    var two = WatchPairingBook(records: [hubA, hubB])
    two.remove(hubId: "hub-b")
    XCTAssertEqual(two.activeHubId, "hub-a")
  }

  func testTheSummariesNameTheHubOrItsHostAndMarkTheActiveOne() {
    let book = WatchPairingBook(records: [hubA, hubB], activeHubId: "hub-b")
    XCTAssertEqual(book.summaries.map(\.title), ["Hub A", "10.0.0.2"])
    XCTAssertEqual(book.summaries.map(\.isActive), [false, true])
  }

  func testANotificationFromAnotherHubGoesToThatHubAndNeverToTheActiveOne() {
    let book = WatchPairingBook(records: [hubA, hubB], activeHubId: "hub-a")
    XCTAssertEqual(book.target(forBase: nil), .active)
    XCTAssertEqual(book.target(forBase: "https://10.0.0.2:8443"), .hub("hub-b"))
    XCTAssertEqual(book.record(for: book.target(forBase: "https://10.0.0.2:8443"))?.credential.token, "token-b")
    // A hub the watch is not paired with, among several: nobody's credential carries the call.
    XCTAssertEqual(book.target(forBase: "https://10.0.0.9"), .none)
    // One hub only: a push naming another address of it is still that hub's.
    XCTAssertEqual(WatchPairingBook(records: [hubA]).target(forBase: "https://10.0.0.9"), .active)
  }

  func testThePhoneFindsARecordByItsOwnId() {
    let book = WatchPairingBook(records: [hubA, hubB])
    XCTAssertEqual(book.record(hubKey: "srv-b")?.hubId, "hub-b")
    XCTAssertNil(book.record(hubKey: "srv-z"))
    XCTAssertEqual(WatchUnpairRequest(["kind": "watch-unpair", "hubKey": "srv-b"])?.hubKey, "srv-b")
    XCTAssertNil(WatchUnpairRequest(["kind": "watch-unpair"]))
  }

  func testTheBookSurvivesTheKeychainAndNormalisesAStrayActiveHub() throws {
    let vault = MemoryVault()
    let keeper = WatchPairingKeeper(vault: vault)
    var book = WatchPairingBook(records: [hubA, hubB], activeHubId: "hub-b")
    XCTAssertTrue(keeper.save(book))
    XCTAssertEqual(keeper.load(), book)
    let stray = Data(#"{"records":[],"activeHubId":"gone"}"#.utf8)
    XCTAssertNil(try JSONDecoder().decode(WatchPairingBook.self, from: stray).activeHubId)
    book.remove(hubId: "hub-a")
    book.remove(hubId: "hub-b")
    XCTAssertTrue(keeper.save(book))
    XCTAssertNil(vault.items[WatchKeychainNames.pairingsAccount])
  }

  func testAWatchPairedBeforeHubsWereListedKeepsItsPairingThroughOneRead() throws {
    let vault = MemoryVault()
    vault.items[WatchKeychainNames.legacyPairingAccount] = try JSONEncoder().encode(hubA)
    let keeper = WatchPairingKeeper(vault: vault)
    let book = keeper.load()
    XCTAssertEqual(book.records, [hubA])
    XCTAssertEqual(book.activeHubId, "hub-a")
    XCTAssertNil(vault.items[WatchKeychainNames.legacyPairingAccount])
    XCTAssertNotNil(vault.items[WatchKeychainNames.pairingsAccount])
    vault.reads = []
    XCTAssertEqual(keeper.load(), book)
    XCTAssertFalse(vault.reads.contains(WatchKeychainNames.legacyPairingAccount))
  }

  func testTheOldItemIsLeftWhenTheListCannotBeKept() throws {
    final class RefusingVault: WatchPairingVault {
      var items: [String: Data] = [:]
      func read(_ account: String) -> Data? { items[account] }
      func write(_ data: Data, account: String) -> Bool { false }
      func remove(_ account: String) { items[account] = nil }
    }
    let vault = RefusingVault()
    vault.items[WatchKeychainNames.legacyPairingAccount] = try JSONEncoder().encode(hubA)
    XCTAssertEqual(WatchPairingKeeper(vault: vault).load().active?.hubId, "hub-a")
    XCTAssertNotNil(vault.items[WatchKeychainNames.legacyPairingAccount])
  }

  func testAGrantNamesThePhonesIdOfTheHub() {
    let body: [String: Any] = ["kind": "watch-pair", "pairingId": "p1", "grant": "dwp_x", "hubs": ["https://10.0.0.2"], "hubKey": "srv-b"]
    XCTAssertEqual(WatchPairingGrant(body)?.hubKey, "srv-b")
  }

  func testFavouritesAreKeptPerHubAndNeverCrossOver() {
    var favourites = WatchFavouritesBook()
    favourites.receive(WatchFavouritesSnapshot(ids: [101, 102], applied: [], hub: "srv-a"), now: 1)
    favourites.receive(WatchFavouritesSnapshot(ids: [201], applied: [], hub: "srv-b"), now: 2)
    XCTAssertEqual(favourites.state(for: "srv-a")?.ids, [101, 102])
    XCTAssertEqual(favourites.state(for: "srv-b")?.ids, [201])
    XCTAssertNil(favourites.state(for: "srv-c"))
    let edit = favourites.toggle(103, hub: "srv-a", editId: "e1", now: 3)
    XCTAssertEqual(edit.hub, "srv-a")
    XCTAssertEqual(favourites.state(for: "srv-b")?.merged(now: 3), [201])
  }

  func testComplicationSnapshotsAreKeptPerHub() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let storeA = WatchComplicationStore(directory: directory, hubId: "hub-a")
    storeA.update { $0.setFavourites([101]) }
    XCTAssertEqual(WatchComplicationStore(directory: directory, hubId: "hub-a").load().favourites, [101])
    XCTAssertEqual(WatchComplicationStore(directory: directory, hubId: "hub-b").load().favourites, [])
    XCTAssertEqual(WatchComplicationStore(directory: directory, hubId: nil).load().favourites, [])
    // The widget follows the hub the app named.
    WatchComplicationStore.setActiveHub("hub-b", in: directory)
    XCTAssertEqual(WatchComplicationStore.activeHub(in: directory), "hub-b")
    WatchComplicationStore.setActiveHub(nil, in: directory)
    XCTAssertNil(WatchComplicationStore.activeHub(in: directory))
  }
}
