import XCTest

@testable import PushKitCore

final class PushKitConfigTests: XCTestCase {
  private let valid: [String: Any] = [
    PushKitConfig.Key.appGroup: "group.test.invalid.app",
    PushKitConfig.Key.keychainGroup: "test.invalid.app.shared",
    PushKitConfig.Key.servicePrefix: "pk",
    PushKitConfig.Key.databasePath: "push/store.db",
    PushKitConfig.Key.darwinNotificationName: "test.invalid.app.saved",
    PushKitConfig.Key.categoryId: "PK_DYNAMIC",
    PushKitConfig.Key.mediaCategoryId: "PK_MEDIA",
    PushKitConfig.Key.teamId: "TEAM000001",
  ]

  func testReadsEveryKeyAndDerivesNames() throws {
    let config = try PushKitConfig(infoDictionary: valid)
    XCTAssertEqual(config.appGroup, "group.test.invalid.app")
    XCTAssertEqual(config.keychainAccessGroup, "TEAM000001.test.invalid.app.shared")
    XCTAssertEqual(config.privateKeyService, "pk-private-key")
    XCTAssertEqual(config.authService, "pk-auth")
    XCTAssertEqual(config.apiEndpointService, "pk-api-endpoint")
    XCTAssertEqual(config.databasePath, "push/store.db")
    XCTAssertEqual(config.categoryId, "PK_DYNAMIC")
    XCTAssertEqual(config.mediaCategoryId, "PK_MEDIA")
  }

  func testMediaCategoryIdIsDerivedWhenTheKeyIsAbsent() throws {
    var info = valid
    info.removeValue(forKey: PushKitConfig.Key.mediaCategoryId)
    XCTAssertEqual(try PushKitConfig(infoDictionary: info).mediaCategoryId, "PK_DYNAMIC-media")
    XCTAssertEqual(try PushKitConfig(infoDictionary: valid).mediaCategoryId, "PK_MEDIA")
    info[PushKitConfig.Key.mediaCategoryId] = ""
    XCTAssertThrowsError(try PushKitConfig(infoDictionary: info))
  }

  func testEveryMissingKeyFailsNamingThatKey() {
    for key in PushKitConfig.Key.all {
      var info = valid
      info.removeValue(forKey: key)
      XCTAssertThrowsError(try PushKitConfig(infoDictionary: info), key) { error in
        XCTAssertEqual(error as? PushKitConfig.ConfigError, .missingKey(key))
      }
    }
  }

  func testEmptyNonStringAndUnexpandedValuesFail() {
    for bad: Any in ["", "   ", 7, "$(PUSHKIT_GROUP)"] {
      var info = valid
      info[PushKitConfig.Key.appGroup] = bad
      XCTAssertThrowsError(try PushKitConfig(infoDictionary: info)) { error in
        XCTAssertEqual(error as? PushKitConfig.ConfigError, .invalidValue(PushKitConfig.Key.appGroup))
      }
    }
  }

  func testWildcardKeychainGroupAndEscapingDatabasePathAreRejected() {
    var wildcard = valid
    wildcard[PushKitConfig.Key.keychainGroup] = "*"
    XCTAssertThrowsError(try PushKitConfig(infoDictionary: wildcard))
    for path in ["/etc/store.db", "../outside.db", "a/../../b.db"] {
      var info = valid
      info[PushKitConfig.Key.databasePath] = path
      XCTAssertThrowsError(try PushKitConfig(infoDictionary: info), path)
    }
  }

  func testLoadFromABundleWithoutTheKeysFails() {
    XCTAssertThrowsError(try PushKitConfig.load(bundle: Bundle(for: PushKitConfigTests.self)))
  }
}
