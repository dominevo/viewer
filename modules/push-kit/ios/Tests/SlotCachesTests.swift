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
    for name in SlotCacheFiles.all { XCTAssertFalse(FileManager.default.fileExists(atPath: directory.appendingPathComponent(name).path), name) }
  }

  /// `expired` reaches `clearCredential`; the app registers again, so the last good designs and grids must survive it.
  func testAnExpiredCredentialKeepsTheServersCaches() throws {
    seed()
    try registration(mine).clearCredential()
    for name in SlotCacheFiles.all { XCTAssertEqual(sections(name), [mine.id, other.id], name) }
  }

  func testASaveThatReadBeforeThePurgeDoesNotBringTheSectionBack() throws {
    seed()
    let readAt = Date().addingTimeInterval(-5)
    SlotCaches.purge(slot: mine, directory: directory)
    for name in SlotCacheFiles.all {
      SlotSectionFile(directory: directory, fileName: name).save(
        slot: mine.id, entries: ["102": ["name": "Hall"]], readAt: readAt, retention: 3600, what: "test", count: "entries")
      XCTAssertEqual(sections(name), [other.id], name)
    }
  }

  func testASaveThatReadAfterThePurgeIsKept() throws {
    seed()
    SlotCaches.purge(slot: mine, directory: directory, now: Date().addingTimeInterval(-10))
    for name in SlotCacheFiles.all {
      SlotSectionFile(directory: directory, fileName: name).save(
        slot: mine.id, entries: ["102": ["name": "Hall"]], readAt: Date().addingTimeInterval(-5), retention: 3600, what: "test",
        count: "entries")
      XCTAssertEqual(sections(name), [mine.id, other.id], name)
    }
  }

  func testASaveThatReadBeforeThePurgeOfAnAbsentFileDoesNotCreateIt() throws {
    let readAt = Date().addingTimeInterval(-5)
    SlotCaches.purge(slot: mine, directory: directory)
    let name = SlotCacheFiles.gridLayouts
    SlotSectionFile(directory: directory, fileName: name).save(
      slot: mine.id, entries: ["x": ["name": "Hall"]], readAt: readAt, retention: 3600, what: "test", count: "entries")
    XCTAssertEqual(sections(name), [])
  }

  private func seedPicker(_ slot: PushSlot) throws {
    let file = DevicePickerFileStub(slot: slot.id)
    try JSONEncoder().encode(file).write(to: directory.appendingPathComponent(SlotCacheFiles.devicePicker))
  }

  private var pickerExists: Bool {
    FileManager.default.fileExists(atPath: directory.appendingPathComponent(SlotCacheFiles.devicePicker).path)
  }

  func testThePurgeDeletesThePickerListOfThatSlot() throws {
    try seedPicker(mine)
    SlotCaches.purge(slot: mine, directory: directory)
    XCTAssertFalse(pickerExists)
  }

  func testThePurgeLeavesAnotherSlotsPickerListAlone() throws {
    try seedPicker(other)
    SlotCaches.purge(slot: mine, directory: directory)
    XCTAssertTrue(pickerExists)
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

/// The slot stamp is all the purge reads of the picker's file; the entries are not its business.
private struct DevicePickerFileStub: Codable { let slot: String }
