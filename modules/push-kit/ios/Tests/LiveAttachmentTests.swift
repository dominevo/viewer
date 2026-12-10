import XCTest

@testable import PushKitCore

final class LiveAttachmentTests: XCTestCase {
  func testLiveHasNoByteCapAndIsNotDownloadable() {
    XCTAssertNil(AttachmentPolicy.byteCap(mediaType: "LIVE"))
    XCTAssertNil(AttachmentPolicy.byteCap(mediaType: "live"))
    XCTAssertNil(AttachmentPolicy.fileExtension(mediaType: "LIVE", urlPath: "/live/1.mp4", mimeType: nil))
  }

  func testLiveURLAcceptsHttpsOnly() {
    XCTAssertNotNil(AttachmentPolicy.liveURL("https://hub.example.com/embed/live?cam=1"))
    XCTAssertNil(AttachmentPolicy.liveURL("http://hub.example.com/embed/live"))
    XCTAssertNil(AttachmentPolicy.liveURL("http://127.0.0.1:8080/embed/live"))
    XCTAssertNil(AttachmentPolicy.liveURL("file:///etc/passwd"))
    XCTAssertNil(AttachmentPolicy.liveURL("javascript:alert(1)"))
    XCTAssertNil(AttachmentPolicy.liveURL("https://"))
    XCTAssertNil(AttachmentPolicy.liveURL("not a url"))
  }

  func testMediaKindMapping() {
    XCTAssertEqual(AttachmentPolicy.mediaKind(mediaType: "LIVE"), .live)
    XCTAssertEqual(AttachmentPolicy.mediaKind(mediaType: "live"), .live)
    XCTAssertNil(AttachmentPolicy.mediaKind(mediaType: "IMAGE"))
    XCTAssertNil(AttachmentPolicy.mediaKind(fileExtension: "live"))
    XCTAssertEqual(AttachmentPolicy.mediaKind(fileExtension: "png"), .image)
  }

  func testSameOriginComparesSchemeHostAndPort() {
    let origin = URL(string: "https://hub.example.com/embed/live")!
    XCTAssertTrue(AttachmentPolicy.isSameOrigin(URL(string: "https://HUB.example.com:443/other?x=1")!, as: origin))
    XCTAssertFalse(AttachmentPolicy.isSameOrigin(URL(string: "https://evil.example.com/embed/live")!, as: origin))
    XCTAssertFalse(AttachmentPolicy.isSameOrigin(URL(string: "http://hub.example.com/embed/live")!, as: origin))
    XCTAssertFalse(AttachmentPolicy.isSameOrigin(URL(string: "https://hub.example.com:8443/embed")!, as: origin))
  }

  private func parse(_ attachments: [String]) throws -> PushPayload {
    try PushPayload.parse(userInfo: ["att": attachments, "tit": "Door"]) { _ in Data() }
  }

  func testPayloadKeepsLiveAndImageAttachments() throws {
    let payload = try parse(["IMAGE:https://hub.example.com/snap.jpg", "LIVE:https://hub.example.com/embed/live?cam=1&t=a:b"])
    XCTAssertEqual(payload.attachments.map(\.mediaType), ["IMAGE", "LIVE"])
    XCTAssertEqual(payload.liveURL?.absoluteString, "https://hub.example.com/embed/live?cam=1&t=a:b")
  }

  func testPayloadLiveURLRejectsCleartextAndPicksNextValid() throws {
    XCTAssertNil(try parse(["LIVE:http://hub.example.com/embed/live"]).liveURL)
    XCTAssertNil(try parse(["IMAGE:https://hub.example.com/snap.jpg"]).liveURL)
    let payload = try parse(["LIVE:http://hub.example.com/a", "live:https://hub.example.com/b"])
    XCTAssertEqual(payload.liveURL?.absoluteString, "https://hub.example.com/b")
  }

  func testUserInfoKeyIsStable() {
    XCTAssertEqual(PushKitUserInfo.liveURL, "pushKitLiveURL")
  }

  func testHandOverSetsValueForValidLive() throws {
    let payload = try parse(["LIVE:https://hub.example.com/embed/live?cam=1"])
    XCTAssertEqual(LiveHandOver.userInfoValue(for: payload), "https://hub.example.com/embed/live?cam=1")
  }

  func testHandOverUnsetForInvalidHttpOrMissing() throws {
    XCTAssertNil(LiveHandOver.userInfoValue(for: try parse(["LIVE:not a url"])))
    XCTAssertNil(LiveHandOver.userInfoValue(for: try parse(["LIVE:http://hub.example.com/live"])))
    XCTAssertNil(LiveHandOver.userInfoValue(for: try parse([])))
  }

  func testHandOverWithLiveAndImage() throws {
    let payload = try parse(["IMAGE:https://hub.example.com/s.jpg", "LIVE:https://hub.example.com/l"])
    XCTAssertEqual(LiveHandOver.userInfoValue(for: payload), "https://hub.example.com/l")
  }

  func testContentSideRead() {
    let key = PushKitUserInfo.liveURL
    XCTAssertEqual(LiveHandOver.url(fromUserInfo: [key: "https://hub.example.com/l"])?.host, "hub.example.com")
    XCTAssertNil(LiveHandOver.url(fromUserInfo: [key: "http://hub.example.com/l"]))
    XCTAssertNil(LiveHandOver.url(fromUserInfo: [key: 5]))
    XCTAssertNil(LiveHandOver.url(fromUserInfo: [:]))
  }
}
