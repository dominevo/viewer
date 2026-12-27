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

  /// Somebody else signed in to the server: nothing of the person before can be read, or read with, any more; the key that opens
  /// the notifications stays, and so does everything of the other server.
  func testAnotherPersonTakesTheCredentialAndTheCachesAndLeavesTheKey() throws {
    seed()
    let slot = try registration(mine)
    let elsewhere = try registration(other)
    try store.write(Data("key".utf8), service: mine.scoped(config.privateKeyService))
    try slot.forgetPerson()
    XCTAssertNil(ApiCredentials.stored(from: slot))
    XCTAssertNil(try slot.accessToken())
    XCTAssertNil(try slot.credentialExpiresAt(), "read as empty: the app asks for a new one")
    XCTAssertFalse(try slot.isCredentialRevoked())
    XCTAssertEqual(try slot.privateKeyPem(), "key")
    XCTAssertTrue(PushKeyIndex(config: config, store: store).slots().contains(mine))
    XCTAssertNotNil(ApiCredentials.stored(from: elsewhere))
    for name in SlotCacheFiles.all { XCTAssertEqual(sections(name), [other.id], name) }
    try slot.write(Registration(apiEndpoint: "https://hub.example", accessToken: "next", expiresAt: 1_900_000_000_000))
    XCTAssertEqual(ApiCredentials.stored(from: slot)?.token, "next")
  }

  /// The keychain refuses: the answers of the person before go all the same, and the app hears of it, so it tries again.
  func testACredentialThatCannotBeDeletedStillTakesTheCachesAndIsReported() throws {
    seed()
    _ = try registration(mine)
    let calendars = CalendarStore(directory: directory)
    let read = CalendarCachedRange(events: [], updatedAt: Date(), truncated: false)
    calendars.save(CalendarCacheFile(slot: mine.id).setting(read, for: "week"))
    let refusing = RegistrationStore(config: config, store: RefusingSecretStore(), slot: mine, cacheDirectory: directory)
    XCTAssertThrowsError(try refusing.forgetPerson())
    for name in SlotCacheFiles.all { XCTAssertEqual(sections(name), [other.id], name) }
    XCTAssertEqual(calendars.load(), CalendarCacheFile(slot: mine.id))
  }

  /// A system widget between the two registrations: the signed-out face, never the person before.
  func testASystemWidgetSaysSignedOutUntilTheNextRegistration() async throws {
    let slot = try registration(mine)
    try slot.forgetPerson()
    let reader = SystemReader(
      credentials: ApiCredentials.stored(from: slot), slot: mine.id, cache: SystemCache(directory: directory), onCredentialRefused: nil)
    let reading = await reader.read(.batteries, everyRow: false, locale: "en")
    XCTAssertEqual(reading, .problem(.signedOut))
  }

  func testAnotherPersonTakesTheCalendarOfThatServerOnly() throws {
    let calendars = CalendarStore(directory: directory)
    let read = CalendarCachedRange(events: [], updatedAt: Date(), truncated: false)
    calendars.save(CalendarCacheFile(slot: other.id).setting(read, for: "week"))
    try registration(mine).forgetPerson()
    XCTAssertEqual(calendars.load().ranges.count, 1)
    calendars.save(CalendarCacheFile(slot: mine.id).setting(read, for: "week"))
    try registration(mine).forgetPerson()
    XCTAssertEqual(calendars.load(), CalendarCacheFile(slot: mine.id))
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
  private let controlsPath = "controls/dlv_AbCdEfGhIjKlMnOpQrStUv"
  private var media: URL { directory.appendingPathComponent(MediaCache.relativeDirectory, isDirectory: true) }
  private var contents: NotificationContentCache { NotificationContentCache(directory: media) }
  private var lists: ControlsPreviewCache { ControlsPreviewCache(directory: media) }
  private let picture = "0123.jpg"

  private func list(_ device: Int) -> CameraControls.Preview {
    CameraControls.Preview(deviceID: device, entries: [], listedAt: Date(), version: "AbCd-_1234x")
  }

  /// A content of each server, two controls lists, and a media file.
  private func seedMedia() throws {
    let body = try Fixtures.data("content/calendar-timed.json")
    for slot in [mine, other] { XCTAssertTrue(contents.write(body, slot: slot, path: contentPath, readAt: Date())) }
    for device in [101, 202] { lists.write(list(device), readAt: Date()) }
    try Data().write(to: media.appendingPathComponent(picture))
  }

  private func mediaFiles() -> Set<String> { Set((try? FileManager.default.contentsOfDirectory(atPath: media.path)) ?? []) }

  func testASignOutDeletesEveryFileOfTheFolder() throws {
    try seedMedia()
    XCTAssertEqual(mediaFiles().count, 5)
    try registration(mine).clear()
    XCTAssertEqual(mediaFiles(), [])
  }

  func testARevokedPairingDeletesThemToo() throws {
    try seedMedia()
    try registration(mine).markCredentialRevoked()
    XCTAssertEqual(mediaFiles(), [])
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

  /// A downloaded picture, in a folder of its own as `Downloader` leaves it.
  private func download(_ bytes: String) throws -> URL {
    let folder = directory.appendingPathComponent("download-\(UUID().uuidString)", isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let file = folder.appendingPathComponent("payload")
    try Data(bytes.utf8).write(to: file)
    return file
  }

  func testAPictureWhoseDownloadBeganBeforeThePurgeLeavesNoFile() throws {
    let loadedAt = Date().addingTimeInterval(-5)
    let file = try download("late")
    SlotCaches.purge(slot: mine, directory: directory)
    XCTAssertNil(try MediaCache.keep(file, as: picture, in: media, of: mine, readAt: loadedAt))
    XCTAssertEqual(mediaFiles(), [])
    XCTAssertFalse(FileManager.default.fileExists(atPath: file.deletingLastPathComponent().path), "the download goes too")
  }

  /// The notification on screen is another server's: its credential still holds, so its picture is there to show.
  func testAPictureOfAServerThatWasNotSignedOutIsKept() throws {
    let loadedAt = Date().addingTimeInterval(-5)
    let file = try download("theirs")
    SlotCaches.purge(slot: mine, directory: directory)
    let kept = try XCTUnwrap(MediaCache.keep(file, as: picture, in: media, of: other, readAt: loadedAt))
    XCTAssertEqual(try String(contentsOf: kept, encoding: .utf8), "theirs")
  }

  /// The phone's clock was a day ahead at the sign-out and was put right since: that stamp says nothing about a read of now.
  func testAPurgeStampedLaterThanNowIsIgnored() throws {
    let body = try Fixtures.data("content/calendar-timed.json")
    SlotCaches.purge(slot: mine, directory: directory, now: Date().addingTimeInterval(24 * 60 * 60))
    XCTAssertNotNil(try MediaCache.keep(download("now"), as: picture, in: media, of: mine, readAt: Date()), "a picture")
    XCTAssertTrue(contents.write(body, slot: mine, path: contentPath, readAt: Date()), "a content")
    lists.write(list(101), readAt: Date())
    XCTAssertEqual(mediaFiles().filter { $0.hasPrefix("controls-") }.count, 1, "a controls list")
    for name in SlotCacheFiles.all {
      SlotSectionFile(directory: directory, fileName: name).save(
        slot: mine.id, entries: ["102": ["name": "Hall"]], readAt: Date(), retention: 3600, what: "test", count: "entries")
      XCTAssertEqual(sections(name), [mine.id], name)
    }
  }

  func testAPictureDownloadedAfterThePurgeIsKeptAndReplacesTheOldOne() throws {
    SlotCaches.purge(slot: mine, directory: directory, now: Date().addingTimeInterval(-10))
    for bytes in ["one", "two"] {
      let file = try download(bytes)
      let kept = try XCTUnwrap(MediaCache.keep(file, as: picture, in: media, of: mine, readAt: Date().addingTimeInterval(-5)))
      XCTAssertEqual(try String(contentsOf: kept, encoding: .utf8), bytes)
      XCTAssertFalse(FileManager.default.fileExists(atPath: file.deletingLastPathComponent().path))
    }
    XCTAssertEqual(mediaFiles(), [picture])
  }

  /// The credential's own moment, taken before the keychain is read.
  func testAStoredCredentialCarriesWhenItWasLoaded() throws {
    let slot = try registration(mine)
    let before = Date()
    let credentials = try XCTUnwrap(ApiCredentials.stored(from: slot))
    XCTAssertGreaterThanOrEqual(credentials.loadedAt, before)
    XCTAssertLessThanOrEqual(credentials.loadedAt, Date())
    let again = ApiCredentials(
      endpoint: credentials.endpoint, token: credentials.token, expiresAt: credentials.expiresAt, loadedAt: .distantPast)
    XCTAssertEqual(credentials, again, "the same credential, whenever it was loaded")
  }

  private let listAnswer = #"{"version":"AbCd-_1234x","deviceId":101,"listedAt":1999900000,"items":[]}"#

  /// The sign-out falls between the load of the credential and the request: the request still goes, its answer is not kept.
  func testAReadWithACredentialLoadedBeforeThePurgeWritesNothing() throws {
    let body = try Fixtures.data("content/calendar-timed.json")
    let credentials = try XCTUnwrap(ApiCredentials.stored(from: registration(mine)))
    SlotCaches.purge(slot: mine, directory: directory)
    let reported = expectation(description: "reported")
    var outcome: String?
    NotificationContentPrefetch.start(
      path: contentPath, slot: mine, credentials: credentials, elapsed: 1,
      transport: Answers(body), cache: contents, grace: DeliveryGrace()
    ) {
      outcome = $0.outcome
      reported.fulfill()
    }
    wait(for: [reported], timeout: 2)
    XCTAssertEqual(outcome, "not-written")
    let coordinator = ContentCoordinator(transport: Answers(body), cache: contents, log: { _, _ in }, onMain: { $0() })
    coordinator.start(path: contentPath, slot: mine, credentials: credentials, supported: true)
    XCTAssertEqual(mediaFiles(), [], "the content")
    ControlsPreview.fetch(
      path: controlsPath, credentials: credentials, transport: Answers(Data(listAnswer.utf8)), cache: lists
    ) { _ in }
    XCTAssertEqual(mediaFiles(), [], "the controls")
  }

  /// The list of the open notification: read, purged while it was in flight, then handed over to be kept.
  func testAnOpenNotificationsListInFlightDuringThePurgeIsNotKept() throws {
    let transport = Held()
    let credentials = try XCTUnwrap(ApiCredentials.stored(from: registration(mine)))
    var kept = KeptControls()
    var listed: CameraControls.Preview?
    ControlsPreview.list(path: controlsPath, credentials: credentials, transport: transport) { listed = try? $0.get() }
    SlotCaches.purge(slot: mine, directory: directory)
    transport.answers[0](LiveGrant.Response(status: 200, body: Data(listAnswer.utf8)))
    kept.keep(try XCTUnwrap(listed), readWith: credentials, in: lists)
    XCTAssertEqual(mediaFiles(), [])
  }

  func testAnOpenNotificationsListIsKeptOnceUntilItChanges() throws {
    let credentials = try XCTUnwrap(ApiCredentials.stored(from: registration(mine)))
    let answer = try XCTUnwrap(CameraControls.parsePreview(Data(listAnswer.utf8)))
    var kept = KeptControls()
    kept.keep(answer, readWith: credentials, in: lists)
    XCTAssertEqual(mediaFiles().count, 1)
    try FileManager.default.removeItem(at: media)
    kept.keep(answer, readWith: credentials, in: lists)
    XCTAssertEqual(mediaFiles(), [], "the same list is not written again")
    var drawn = KeptControls()
    drawn.drew(answer)
    drawn.keep(answer, readWith: credentials, in: lists)
    XCTAssertEqual(mediaFiles(), [], "nor the one the file already held")
  }

  /// Answers at once.
  private struct Answers: CameraControls.Transport {
    let body: Data
    init(_ body: Data) { self.body = body }
    func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
      completion(LiveGrant.Response(status: 200, body: body))
    }
  }

  /// Each reader gives the moment its credential was loaded, not the moment its answer came.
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
      path: controlsPath, credentials: credentials, transport: controls, cache: lists
    ) { _ in }
    wait(for: [asked], timeout: 2)
    SlotCaches.purge(slot: mine, directory: directory)
    prefetch.answers[0](LiveGrant.Response(status: 200, body: body))
    opening.answers[0](LiveGrant.Response(status: 200, body: body))
    XCTAssertNotNil(CameraControls.parsePreview(Data(listAnswer.utf8)), "a list that would be stored")
    controls.answers[0](LiveGrant.Response(status: 200, body: Data(listAnswer.utf8)))
    XCTAssertEqual(outcome, "not-written")
    XCTAssertEqual(mediaFiles(), [])
  }

  func testNoTestClearsTheCachesOfTheRealContainer() throws {
    let folder = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
    for file in try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) where file.pathExtension == "swift" {
      for line in try String(contentsOf: file, encoding: .utf8).split(separator: "\n")
      where line.contains("RegistrationStore" + "(config:") || line.contains("RegistrationStore" + ".clearAll(") {
        XCTAssertTrue(line.contains("cacheDirectory:"), "\(file.lastPathComponent): \(line)")
      }
    }
  }
}

/// The slot stamp is all the purge reads of the picker's file; the entries are not its business.
private struct DevicePickerFileStub: Codable { let slot: String }

/// A keychain that deletes nothing.
private struct RefusingSecretStore: SecretStore {
  struct Refused: Error {}
  func read(service: String) throws -> Data? { nil }
  func write(_ data: Data, service: String) throws {}
  func remove(service: String) throws { throw Refused() }
}
