import XCTest

@testable import PushKitCore

/// The designs and saved grids a widget caches per server die with that server's credential (planning#1417, #1431): cleared,
/// revoked or signed out, and only that slot's sections.
final class SlotCachesTests: XCTestCase {
  private let config = PushKitConfig(
    appGroup: "group.test", keychainGroup: "test.pushkit", servicePrefix: "pk-test", databasePath: "x/y.db",
    darwinNotificationName: "test.saved", categoryId: "DYNAMIC", teamId: "TEAM123456")
  private var directory: URL!
  private var store: InMemorySecretStore!
  private let mine = PushSlot.hub(key: "a")
  private let other = PushSlot.hub(key: "b")

  override func setUp() {
    directory = FileManager.default.temporaryDirectory.appendingPathComponent("slotcaches-\(UUID().uuidString)", isDirectory: true)
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    store = InMemorySecretStore()
  }

  override func tearDown() { try? FileManager.default.removeItem(at: directory) }

  /// Both cache files with a section for each of the two servers.
  private func seed() {
    for name in SlotCacheFiles.all {
      let file = SlotSectionFile(directory: directory, fileName: name)
      for slot in [mine, other] {
        file.save(slot: slot.id, entries: ["101": ["name": "Kitchen"]], retention: 3600, what: "test", count: "entries")
      }
    }
  }

  private func sections(_ name: String) -> Set<String> {
    Set(SlotSectionFile(directory: directory, fileName: name).read().keys)
  }

  private func registration(_ slot: PushSlot) throws -> RegistrationStore {
    let registration = RegistrationStore(config: config, store: store, slot: slot, cacheDirectory: directory)
    try registration.write(Registration(apiEndpoint: "https://hub.example", accessToken: "tok", expiresAt: 1_900_000_000_000))
    return registration
  }

  func testPurgeRemovesOnlyTheSlotFromEveryCacheFile() {
    seed()
    SlotCaches.purge(slot: mine, directory: directory)
    for name in SlotCacheFiles.all { XCTAssertEqual(sections(name), [other.id], name) }
  }

  func testAMissingFileOrSectionIsLeftAlone() throws {
    SlotCaches.purge(slot: mine, directory: directory)
    XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: directory.path), [])
  }

  func testClearingTheCredentialPurgesTheServersCaches() throws {
    seed()
    try registration(mine).clearCredential()
    for name in SlotCacheFiles.all { XCTAssertEqual(sections(name), [other.id], name) }
  }

  func testARevokedPairingPurgesTheServersCaches() throws {
    seed()
    try registration(mine).markCredentialRevoked()
    for name in SlotCacheFiles.all { XCTAssertEqual(sections(name), [other.id], name) }
  }

  func testASignOutOfTheSlotPurgesTheServersCaches() throws {
    seed()
    let slot = try registration(mine)
    try slot.clear()
    for name in SlotCacheFiles.all { XCTAssertEqual(sections(name), [other.id], name) }
  }

  func testARefusedTokenThatIsNoLongerTheSlotsKeepsTheCaches() throws {
    seed()
    try registration(mine).clearCredential(ifToken: "an older token")
    for name in SlotCacheFiles.all { XCTAssertEqual(sections(name), [mine.id, other.id], name) }
  }

  func testARotatedCredentialKeepsTheCaches() throws {
    seed()
    try registration(mine).markCredentialExpired()
    for name in SlotCacheFiles.all { XCTAssertEqual(sections(name), [mine.id, other.id], name) }
  }
}
