import XCTest

@testable import PushKitCore

/// The `content` reference travelling through the push (planning#1502), in the shape of the review reference.
final class ContentWiringTests: XCTestCase {
  private let ref = "dlv_AbCdEfGhIjKlMnOpQrStUv"
  private lazy var path = "content/\(ref)"

  private func parse(_ extra: [String: Any]) throws -> PushPayload {
    try PushPayload.parse(userInfo: ["enc": "x"], language: "en") { _ in
      try JSONSerialization.data(withJSONObject: ["tit": "Meeting"].merging(extra) { $1 })
    }
  }

  func testAWellFormedReferenceIsReadAndHandedOver() throws {
    let payload = try parse(["content": path])
    XCTAssertEqual(payload.contentValue, path)
    XCTAssertEqual(payload.contentPath, path)
    XCTAssertFalse(payload.contentIsMalformed)
    XCTAssertEqual(ContentHandOver.userInfoValue(for: payload), path)
    XCTAssertEqual(ContentHandOver.path(fromUserInfo: [PushKitUserInfo.contentPath: path]), path)
  }

  func testAMalformedReferenceIsIgnoredAndFlaggedForTheLog() throws {
    for bad in ["content/7", "controls/\(ref)", "review/\(ref)", "content/\(ref)/frame", "/content/\(ref)", "content/\(ref)?a=1", "content/../\(ref)", "content"] {
      let payload = try parse(["content": bad])
      XCTAssertEqual(payload.contentValue, bad, "the raw value is kept for the log")
      XCTAssertNil(payload.contentPath, bad)
      XCTAssertTrue(payload.contentIsMalformed, bad)
      XCTAssertNil(ContentHandOver.userInfoValue(for: payload), bad)
    }
    XCTAssertNil(ContentHandOver.path(fromUserInfo: [PushKitUserInfo.contentPath: "review/\(ref)"]))
    XCTAssertNil(ContentHandOver.path(fromUserInfo: [PushKitUserInfo.contentPath: 7]))
    XCTAssertNil(ContentHandOver.path(fromUserInfo: [PushKitUserInfo.reviewPath: path]), "its own key only")
  }

  func testThePushWithoutAReferenceCarriesNone() throws {
    let payload = try parse([:])
    XCTAssertNil(payload.contentValue)
    XCTAssertNil(payload.contentPath)
    XCTAssertFalse(payload.contentIsMalformed)
    XCTAssertNil(ContentHandOver.userInfoValue(for: payload))
  }

  func testTheFullPayloadFetchedForATrimmedPushSuppliesTheReference() throws {
    let trimmed = try parse(["more": "push/delivery/\(ref)"])
    let full = try parse(["content": path])
    XCTAssertEqual(trimmed.inheritingHubAccess(from: full).contentPath, path)
    XCTAssertEqual(full.inheritingHubAccess(from: trimmed).contentPath, path, "what this payload carries wins, or stays")
  }

  func testTheReviewAndContentReferencesAreIndependent() throws {
    let both = try parse(["content": path, "review": "review/\(ref)"])
    XCTAssertEqual(both.contentPath, path)
    XCTAssertEqual(both.reviewPath, "review/\(ref)")
    XCTAssertNil(try parse(["review": "review/\(ref)"]).contentPath)
    XCTAssertNil(try parse(["content": path]).reviewPath)
  }

  func testOnlyTheContentShapeIsRequestable() {
    let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "T")
    XCTAssertEqual(HubRoute.unavailableReason(path: path, credentials: credentials), "bad-request")
    for bad in ["content/\(ref)/frame", "content/\(ref)/x", "content/7", "content", "content/\(ref)/\(ref)"] {
      XCTAssertEqual(HubRoute.unavailableReason(path: bad, credentials: credentials), "bad-path", bad)
    }
    let insecure = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T")
    XCTAssertEqual(HubRoute.unavailableReason(path: path, credentials: insecure), "insecure-endpoint")
  }

  func testAContentReferenceAloneJustifiesTheExtensionCategory() throws {
    XCTAssertTrue(ExtensionCategory.neededByPayload(try parse(["content": path]), hasButtons: false))
    XCTAssertFalse(ExtensionCategory.neededByPayload(try parse(["content": "content/7"]), hasButtons: false))
    XCTAssertFalse(ExtensionCategory.neededByPayload(try parse([:]), hasButtons: false))
    XCTAssertTrue(ExtensionCategory.needed(hasButtons: false, hasImage: false, hasLive: false, hasGrant: false, hasContent: true))
    XCTAssertFalse(ExtensionCategory.needed(hasButtons: false, hasImage: false, hasLive: false, hasGrant: false))
  }
}
