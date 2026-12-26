import UserNotifications
import XCTest

@testable import PushKitCore

final class InMemorySecretStore: SecretStore {
  var items: [String: Data] = [:]
  func read(service: String) throws -> Data? { items[service] }
  func write(_ data: Data, service: String) throws { items[service] = data }
  func remove(service: String) throws { items[service] = nil }
}

final class PushKitExtensionSupportTests: XCTestCase {
  private let config = PushKitConfig(
    appGroup: "group.test", keychainGroup: "test.pushkit", servicePrefix: "pk-test", databasePath: "x/y.db",
    darwinNotificationName: "test.saved", categoryId: "DYNAMIC", teamId: "TEAM123456")

  // MARK: registration

  func testRegistrationWriteReadAndClear() throws {
    let store = RegistrationStore(config: config, store: InMemorySecretStore(), cacheDirectory: TestCaches.directory)
    try store.write(Registration(apiEndpoint: "https://api.example.test", accessToken: "tok"))
    XCTAssertEqual(try store.apiEndpoint(), "https://api.example.test")
    XCTAssertEqual(try store.accessToken(), "tok")
    try store.clear()
    XCTAssertNil(try store.apiEndpoint())
    XCTAssertNil(try store.accessToken())
  }

  func testRewriteWithoutTokenRemovesTheOldToken() throws {
    let store = RegistrationStore(config: config, store: InMemorySecretStore(), cacheDirectory: TestCaches.directory)
    try store.write(Registration(apiEndpoint: "https://a.example.test", accessToken: "old"))
    try store.write(Registration())
    XCTAssertNil(try store.accessToken())
    XCTAssertNil(try store.apiEndpoint())
  }

  /// The key is generated on the phone and committed separately: a registration write never carries or removes it.
  func testWriteNeverTouchesTheKeyItems() throws {
    let backing = InMemorySecretStore()
    try backing.write(Data("PEM".utf8), service: config.privateKeyService)
    let store = RegistrationStore(config: config, store: backing, cacheDirectory: TestCaches.directory)
    try store.write(Registration(apiEndpoint: "https://a.example.test"))
    XCTAssertEqual(try store.privateKeyPem(), "PEM")
    try store.write(Registration())
    XCTAssertEqual(try store.privateKeyPem(), "PEM")
  }

  // MARK: failure flag

  func testFailureFlagRoundTrip() throws {
    let defaults = try XCTUnwrap(UserDefaults(suiteName: "pushkit-tests-\(UUID().uuidString)"))
    let flag = DecryptionFailureFlag(defaults: defaults, servicePrefix: "pk-test")
    XCTAssertNil(flag.read())
    let when = Date(timeIntervalSince1970: 1_800_000_000)
    flag.set(.missingKey, at: when)
    XCTAssertEqual(flag.read(), .init(reason: .missingKey, at: when))
    flag.clear()
    XCTAssertNil(flag.read())
  }

  // MARK: log and fallback text

  func testLogLineCarriesNoContent() {
    let line = PushKitLog.format(
      "fetch failed for https://hub.example.test/x?sig=SECRET",
      ["title": "Front door", "host": "hub.example.test", "count": 2, "url": "https://hub.example.test/a?sig=1"])
    XCTAssertFalse(line.contains("SECRET"))
    XCTAssertFalse(line.contains("Front door"))
    XCTAssertTrue(line.contains("count=2"))
    XCTAssertTrue(line.contains("title=<redacted>"))
  }

  func testFallbackFollowsTheDeviceLanguage() {
    XCTAssertEqual(FallbackText.make(preferredLanguages: ["it-IT", "en"]).title, "Nuova notifica")
    XCTAssertEqual(FallbackText.make(preferredLanguages: ["en-US"]).title, "New notification")
    XCTAssertEqual(FallbackText.make(preferredLanguages: []).title, "New notification")
  }

  // MARK: attachments

  func testAttachmentCapsAndTypes() {
    XCTAssertEqual(AttachmentPolicy.byteCap(mediaType: "image"), AttachmentPolicy.imageCap)
    XCTAssertNil(AttachmentPolicy.byteCap(mediaType: "ICON"))
    XCTAssertTrue(AttachmentPolicy.isDownloadable(URL(string: "https://hub.example.test/a.jpg")!))
    XCTAssertFalse(AttachmentPolicy.isDownloadable(URL(string: "file:///etc/passwd")!))
    XCTAssertFalse(AttachmentPolicy.isDownloadable(URL(string: "data:text/plain,hi")!))
  }

  func testFileExtensionComesFromAnAllowList() {
    XCTAssertEqual(AttachmentPolicy.fileExtension(mediaType: "IMAGE", urlPath: "/m/snap.PNG", mimeType: nil), "png")
    XCTAssertEqual(
      AttachmentPolicy.fileExtension(mediaType: "IMAGE", urlPath: "/m/snap", mimeType: "image/png; charset=x"), "png")
    // A path extension of another kind is not trusted.
    XCTAssertEqual(AttachmentPolicy.fileExtension(mediaType: "IMAGE", urlPath: "/m/x.mp4", mimeType: nil), "jpg")
    XCTAssertEqual(AttachmentPolicy.fileExtension(mediaType: "VIDEO", urlPath: "/m/x", mimeType: nil), "mp4")
    XCTAssertNil(AttachmentPolicy.fileExtension(mediaType: "ICON", urlPath: "/m/x.png", mimeType: nil))
  }

  // MARK: categories

  func testBuilderMapsActionsAndReportsWhatItDrops() {
    let actions = [
      ActionModel(type: .navigate, value: "viewer://camera/1", title: "Open camera"),
      ActionModel(type: .backgroundCall, value: "POST::https://hub.example.test/a?sig=1", title: "Arm", destructive: true, authenticationRequired: true),
      ActionModel(type: .markAsRead, value: "mark_as_read_notification", title: "Read"),
      ActionModel(type: .backgroundCall, value: "nonsense", title: "Broken"),
      ActionModel(type: .openNotification, value: "id", title: nil),
    ]
    let built = ActionCategoryBuilder.build(categoryId: "DYNAMIC", actions: actions, hasToken: false)
    XCTAssertEqual(built.buttons.map(\.identifier), ["pk.0", "pk.1"])
    XCTAssertEqual(
      built.dropped,
      [
        DroppedAction(type: .markAsRead, reason: "token-required"),
        DroppedAction(type: .backgroundCall, reason: "malformed-value"),
        DroppedAction(type: .openNotification, reason: "missing-title"),
      ])
    let category = built.category
    XCTAssertEqual(category?.identifier, "DYNAMIC")
    XCTAssertTrue(category?.actions[0].options.contains(.foreground) ?? false)
    XCTAssertTrue(category?.actions[1].options.contains(.authenticationRequired) ?? false)
    XCTAssertTrue(category?.actions[1].options.contains(.destructive) ?? false)
    XCTAssertFalse(category?.actions[1].options.contains(.foreground) ?? true)
  }

  func testTokenUnlocksApiActions() {
    let built = ActionCategoryBuilder.build(
      categoryId: "DYNAMIC", actions: [ActionModel(type: .markAsRead, value: "x", title: "Read")], hasToken: true)
    XCTAssertEqual(built.buttons.count, 1)
    XCTAssertTrue(built.dropped.isEmpty)
  }

  func testNoButtonsMeansNoCategory() {
    let built = ActionCategoryBuilder.build(categoryId: "DYNAMIC", actions: [], hasToken: false)
    XCTAssertNil(built.category)
  }

  func testMergeKeepsOtherCategoriesAndReplacesTheSameId() {
    let other = UNNotificationCategory(identifier: "OTHER", actions: [], intentIdentifiers: [], options: [])
    let stale = UNNotificationCategory(
      identifier: "DYNAMIC", actions: [UNNotificationAction(identifier: "old", title: "Old", options: [])],
      intentIdentifiers: [], options: [])
    let fresh = UNNotificationCategory(
      identifier: "DYNAMIC", actions: [UNNotificationAction(identifier: "pk.0", title: "New", options: [])],
      intentIdentifiers: [], options: [])
    let merged = CategoryMerge.merge(existing: [other, stale], adding: fresh)
    XCTAssertEqual(Set(merged.map(\.identifier)), ["OTHER", "DYNAMIC"])
    XCTAssertEqual(merged.first { $0.identifier == "DYNAMIC" }?.actions.first?.identifier, "pk.0")
  }

  func testDroppedActionCountSeesUnknownTypes() throws {
    let payload = try PushPayload.parse(
      userInfo: ["a": [["t": 3, "title": "Open"], ["t": 99, "title": "Future"]]], decrypt: { _ in Data() })
    XCTAssertEqual(payload.actions.count, 1)
    XCTAssertEqual(payload.droppedActionCount, 1)
  }
}

final class ExtensionCategoryTests: XCTestCase {
  func testMediaWithoutButtonsGetsTheCategory() {
    XCTAssertTrue(ExtensionCategory.needed(hasButtons: false, hasImage: true, hasLive: false, hasGrant: false))
    XCTAssertTrue(ExtensionCategory.needed(hasButtons: false, hasImage: false, hasLive: true, hasGrant: false))
    XCTAssertTrue(ExtensionCategory.needed(hasButtons: false, hasImage: false, hasLive: false, hasGrant: true))
  }

  func testButtonsAloneGetTheCategoryAndTextOnlyDoesNot() {
    XCTAssertTrue(ExtensionCategory.needed(hasButtons: true, hasImage: false, hasLive: false, hasGrant: false))
    XCTAssertFalse(ExtensionCategory.needed(hasButtons: false, hasImage: false, hasLive: false, hasGrant: false))
  }

  func testPayloadDecisionReadsAttachments() throws {
    func parse(_ att: [String]) throws -> PushPayload {
      try PushPayload.parse(userInfo: ["att": att, "tit": "Door"]) { _ in Data() }
    }
    XCTAssertFalse(ExtensionCategory.neededByPayload(try parse([]), hasButtons: false))
    XCTAssertTrue(ExtensionCategory.neededByPayload(try parse(["IMAGE:https://h.example.com/a.jpg"]), hasButtons: false))
    XCTAssertTrue(ExtensionCategory.neededByPayload(try parse(["LIVE:https://h.example.com/embed/live"]), hasButtons: false))
    XCTAssertTrue(ExtensionCategory.neededByPayload(try parse(["VIDEO:https://h.example.com/c.mp4"]), hasButtons: false))
    XCTAssertTrue(ExtensionCategory.needed(hasButtons: false, hasImage: false, hasLive: false, hasGrant: false, hasMedia: true))
    XCTAssertFalse(ExtensionCategory.neededByPayload(try parse(["LIVE:http://h.example.com/embed/live"]), hasButtons: false))
  }

  func testEmptyCategoryMergesAndKeepsOthers() {
    let other = UNNotificationCategory(identifier: "OTHER", actions: [], intentIdentifiers: [], options: [])
    let merged = CategoryMerge.merge(existing: [other], adding: ExtensionCategory.empty(id: "DYNAMIC"))
    XCTAssertEqual(Set(merged.map(\.identifier)), ["OTHER", "DYNAMIC"])
    XCTAssertTrue(merged.first { $0.identifier == "DYNAMIC" }!.actions.isEmpty)
  }
}

final class CategoryRegistrationTests: XCTestCase {
  private func withActions(_ id: String) -> UNNotificationCategory {
    UNNotificationCategory(
      identifier: id, actions: [UNNotificationAction(identifier: "pk.0", title: "Open", options: [])],
      intentIdentifiers: [], options: [])
  }

  func testEmptyCategoryDoesNotWipeExistingActions() {
    let merged = CategoryMerge.merge(existing: [withActions("X")], adding: ExtensionCategory.empty(id: "X"))
    XCTAssertEqual(merged.first { $0.identifier == "X" }?.actions.map(\.identifier), ["pk.0"])
  }

  func testNoButtonsWithExistingMediaCategoryReusesIt() {
    let plan = CategoryRegistration.plan(
      built: nil, neededWithoutButtons: true, mediaCategoryId: "X-media", existingIds: ["X", "X-media"])
    guard case .reuseExisting(let id) = plan else { return XCTFail("\(plan)") }
    XCTAssertEqual(id, "X-media")
  }

  func testNoButtonsWithoutMediaCategoryRegistersItEmpty() {
    let plan = CategoryRegistration.plan(
      built: nil, neededWithoutButtons: true, mediaCategoryId: "X-media", existingIds: ["X"])
    guard case .register(let category) = plan else { return XCTFail("\(plan)") }
    XCTAssertEqual(category.identifier, "X-media")
    XCTAssertTrue(category.actions.isEmpty)
  }

  /// The dynamic category holds the last push's buttons: a button-less push must never be bound to it.
  func testNoButtonsNeverUsesTheDynamicCategory() {
    for existing: Set<String> in [[], ["X"], ["X", "X-media"]] {
      let plan = CategoryRegistration.plan(
        built: nil, neededWithoutButtons: true, mediaCategoryId: "X-media", existingIds: existing)
      switch plan {
      case .reuseExisting(let id): XCTAssertEqual(id, "X-media")
      case .register(let category): XCTAssertEqual(category.identifier, "X-media")
      case .skip: XCTFail("media needs the extension")
      }
    }
  }

  func testButtonsRegisterTheirCategory() {
    let plan = CategoryRegistration.plan(
      built: withActions("X"), neededWithoutButtons: false, mediaCategoryId: "X-media", existingIds: ["X"])
    guard case .register(let category) = plan else { return XCTFail("\(plan)") }
    XCTAssertEqual(category.identifier, "X")
    XCTAssertEqual(category.actions.count, 1)
  }

  func testNothingToShowSkips() {
    let plan = CategoryRegistration.plan(
      built: nil, neededWithoutButtons: false, mediaCategoryId: "X-media", existingIds: ["X"])
    guard case .skip = plan else { return XCTFail("\(plan)") }
  }
}
