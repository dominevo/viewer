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

  // MARK: the media-cache folder

  private let contentPath = "content/dlv_AbCdEfGhIjKlMnOpQrStUv"
  private var media: URL { directory.appendingPathComponent(MediaCache.relativeDirectory, isDirectory: true) }
  private var contents: NotificationContentCache { NotificationContentCache(directory: media) }
  private var lists: ControlsPreviewCache { ControlsPreviewCache(directory: media) }
  private let foreign = "0123.jpg"

  private func list(_ device: Int) -> CameraControls.Preview {
    CameraControls.Preview(deviceID: device, entries: [], listedAt: Date(), version: "AbCd-_1234x")
  }

  /// A content of each server, two controls lists, and a media file.
  private func seedMedia() throws {
    let body = try Fixtures.data("content/calendar-timed.json")
    for slot in [mine, other] { XCTAssertTrue(contents.write(body, slot: slot, path: contentPath, readAt: Date())) }
    for device in [101, 202] { lists.write(list(device), readAt: Date()) }
    try Data().write(to: media.appendingPathComponent(foreign))
  }

  private func mediaFiles() -> Set<String> { Set((try? FileManager.default.contentsOfDirectory(atPath: media.path)) ?? []) }

  private func theOthersOnly() throws -> Set<String> {
    [try XCTUnwrap(NotificationContentCache.fileName(slot: other, path: contentPath)), foreign]
  }

  func testASignOutDeletesTheSlotsContentsAndEveryControlsListAndNothingElse() throws {
    try seedMedia()
    XCTAssertEqual(mediaFiles().count, 5)
    try registration(mine).clear()
    XCTAssertEqual(mediaFiles(), try theOthersOnly())
    XCTAssertNotNil(contents.read(slot: other, path: contentPath))
  }

  func testARevokedPairingDeletesThemToo() throws {
    try seedMedia()
    try registration(mine).markCredentialRevoked()
    XCTAssertEqual(mediaFiles(), try theOthersOnly())
  }

  func testAnExpiredOrRotatedCredentialKeepsThem() throws {
    try seedMedia()
    try registration(mine).clearCredential()
    try registration(mine).markCredentialExpired()
    XCTAssertEqual(mediaFiles().count, 5)
  }

  func testAReadBegunBeforeThePurgeWritesNothingAfterIt() throws {
    let body = try Fixtures.data("content/calendar-timed.json")
    let readAt = Date().addingTimeInterval(-5)
    // Nothing was ever kept: the folder does not even exist.
    SlotCaches.purge(slot: mine, directory: directory)
    XCTAssertFalse(contents.write(body, slot: mine, path: contentPath, readAt: readAt))
    lists.write(list(101), readAt: readAt)
    XCTAssertEqual(mediaFiles(), [])
    XCTAssertTrue(contents.write(body, slot: other, path: contentPath, readAt: readAt), "another server was not purged")
  }

  func testAReadBegunAfterThePurgeIsKept() throws {
    let body = try Fixtures.data("content/calendar-timed.json")
    SlotCaches.purge(slot: mine, directory: directory, now: Date().addingTimeInterval(-10))
    let readAt = Date().addingTimeInterval(-5)
    XCTAssertTrue(contents.write(body, slot: mine, path: contentPath, readAt: readAt))
    lists.write(list(101), readAt: readAt)
    XCTAssertEqual(mediaFiles().count, 2)
  }

  private final class Held: CameraControls.Transport {
    var answers: [(LiveGrant.Response) -> Void] = []
    var asked: (() -> Void)?
    func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
      answers.append(completion)
      asked?()
    }
  }

  /// Each reader gives the moment it began, not the moment its answer came.
  func testAReadInFlightDuringThePurgeWritesNothing() throws {
    let body = try Fixtures.data("content/calendar-timed.json")
    let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "T", expiresAt: nil)
    let asked = expectation(description: "asked")
    asked.expectedFulfillmentCount = 3
    let prefetch = Held()
    let opening = Held()
    let controls = Held()
    for transport in [prefetch, opening, controls] { transport.asked = { asked.fulfill() } }
    var outcome: String?
    NotificationContentPrefetch.start(
      path: contentPath, slot: mine, credentials: credentials, elapsed: 1, transport: prefetch, cache: contents, grace: DeliveryGrace()
    ) { outcome = $0.outcome }
    let coordinator = ContentCoordinator(transport: opening, cache: contents, log: { _, _ in }, onMain: { $0() })
    coordinator.start(path: contentPath, slot: mine, credentials: credentials, supported: true)
    ControlsPreview.fetch(
      path: "controls/dlv_AbCdEfGhIjKlMnOpQrStUv", credentials: credentials, transport: controls, cache: lists
    ) { _ in }
    wait(for: [asked], timeout: 2)
    SlotCaches.purge(slot: mine, directory: directory)
    prefetch.answers[0](LiveGrant.Response(status: 200, body: body))
    opening.answers[0](LiveGrant.Response(status: 200, body: body))
    let answer = #"{"version":"AbCd-_1234x","deviceId":101,"listedAt":1999900000,"items":[]}"#
    XCTAssertNotNil(CameraControls.parsePreview(Data(answer.utf8)), "a list that would be stored")
    controls.answers[0](LiveGrant.Response(status: 200, body: Data(answer.utf8)))
    XCTAssertEqual(outcome, "not-written")
    XCTAssertEqual(mediaFiles(), [])
  }
}

/// The slot stamp is all the purge reads of the picker's file; the entries are not its business.
private struct DevicePickerFileStub: Codable { let slot: String }
