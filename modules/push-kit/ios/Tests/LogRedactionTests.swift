import XCTest

@testable import PushKitCore

final class LogRedactionTests: XCTestCase {
  func testURLKeepsOnlySchemeAndHost() {
    XCTAssertEqual(
      LogRedaction.redact(url: URL(string: "https://hub.example.test/api/ack?sig=SECRET#frag")!),
      "https://hub.example.test/…")
    XCTAssertEqual(LogRedaction.redact(url: URL(string: "http://[::1]:8080/x?sig=SECRET")!), "http://[::1]/…")
    XCTAssertEqual(LogRedaction.redact(url: URL(string: "https://user:pw@hub.example.test/x")!), "https://hub.example.test/…")
  }

  func testTextLosesUrlsBearerAndSecrets() {
    let line = "call POST::https://hub.example.test/a?sig=SECRET-1 failed, Bearer abc.DEF-123 and token=SECRET-2"
    let cleaned = LogRedaction.redact(text: line)
    for secret in ["SECRET-1", "SECRET-2", "abc.DEF-123", "hub.example.test"] {
      XCTAssertFalse(cleaned.contains(secret), "\(secret) leaked in: \(cleaned)")
    }
    XCTAssertTrue(cleaned.contains("failed"))
  }

  func testIPv6UrlInTextIsRemovedWhole() {
    let cleaned = LogRedaction.redact(text: "POST::http://[::1]:8080/a?sig=SECRET")
    XCTAssertFalse(cleaned.contains("SECRET"))
    XCTAssertFalse(cleaned.contains("8080"))
  }

  func testMetadataRedactsSensitiveKeysAndScrubsTheRest() {
    let cleaned = LogRedaction.redact(metadata: [
      "title": "Front door", "body": "Person", "url": "https://h.example.test/x?sig=S", "token": "t",
      "tapAction": ["value": "https://h.example.test/y"],
      "error": "GET https://h.example.test/z?sig=S2 returned 403",
      "attachmentCount": 2,
      "nested": ["Authorization": "Bearer xyz", "reason": "token=abc"],
      "list": ["see https://h.example.test/q?sig=S3"],
    ])
    XCTAssertEqual(cleaned["title"] as? String, LogRedaction.placeholder)
    XCTAssertEqual(cleaned["body"] as? String, LogRedaction.placeholder)
    XCTAssertEqual(cleaned["url"] as? String, LogRedaction.placeholder)
    XCTAssertEqual(cleaned["token"] as? String, LogRedaction.placeholder)
    XCTAssertEqual(cleaned["tapAction"] as? String, LogRedaction.placeholder)
    XCTAssertEqual(cleaned["attachmentCount"] as? Int, 2)
    let rendered = "\(cleaned)"
    for secret in ["sig=S", "Person", "Front door", "Bearer xyz", "token=abc", "h.example.test"] {
      XCTAssertFalse(rendered.contains(secret), "\(secret) leaked in: \(rendered)")
    }
  }

  func testPushKitMediaUrlsNeverReachALogLine() {
    let media: [[String: String]] = [
      ["kind": "IMAGE", "url": "https://h.example.test/m/a.jpg?token=SECRET-A"],
      ["kind": "VIDEO", "url": "https://h.example.test/m/b.mp4?sig=SECRET-B"],
    ]
    let flat = LogRedaction.redact(metadata: [PushKitUserInfo.media: media, "count": 2])
    let nested = LogRedaction.redact(metadata: ["userInfo": [PushKitUserInfo.media: media]])
    let strings = LogRedaction.redact(metadata: ["other": media.map { $0["url"]! }])
    for rendered in ["\(flat)", "\(nested)", "\(strings)"] {
      for leak in ["SECRET-A", "SECRET-B", "h.example.test", "a.jpg"] {
        XCTAssertFalse(rendered.contains(leak), "\(leak) leaked in: \(rendered)")
      }
    }
    XCTAssertEqual(flat["count"] as? Int, 2)
    // The whole list is withheld by its key, not only the `url` fields it holds today.
    XCTAssertEqual(flat[PushKitUserInfo.media] as? String, LogRedaction.placeholder)
  }

  func testPayloadSummaryCarriesCountsNeverContent() throws {
    let vector = try Fixtures.vector("dominevo-actions")
    let decryptor = try Fixtures.decryptor()
    let payload = try PushPayload.parse(userInfo: vector.userInfo) { try decryptor.decrypt($0) }
    let summary = LogRedaction.summary(of: payload)
    XCTAssertEqual(summary, "push encrypted=true attachments=1 actions=2 selfDownload=false")
    for content in ["Front door", "Person", "hub.example.test", "SIGNATURE"] {
      XCTAssertFalse(summary.contains(content))
    }
  }
}
