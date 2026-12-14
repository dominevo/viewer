import XCTest

@testable import PushKitCore

final class MediaAttachmentPlanTests: XCTestCase {
  private func att(_ type: String, _ name: String) -> PushAttachment {
    PushAttachment(mediaType: type, url: "https://example.com/\(name)")
  }

  private func order(_ attachments: [PushAttachment]) -> [String] {
    AttachmentPlan.candidates(from: attachments).map { $0.url.replacingOccurrences(of: "https://example.com/", with: "") }
  }

  func testImageComesBeforeGifWhateverThePayloadOrder() {
    XCTAssertEqual(order([att("GIF", "a.gif"), att("IMAGE", "b.jpg")]), ["b.jpg", "a.gif"])
  }

  func testAudioIsNeverACandidate() {
    XCTAssertEqual(order([att("AUDIO", "a.m4a"), att("IMAGE", "b.jpg")]), ["b.jpg"])
    XCTAssertEqual(order([att("AUDIO", "a.m4a")]), [])
  }

  func testEveryImageIsTriedBeforeTheGif() {
    XCTAssertEqual(
      order([att("GIF", "g.gif"), att("IMAGE", "i1.jpg"), att("VIDEO", "v.mp4"), att("IMAGE", "i2.jpg")]),
      ["i1.jpg", "i2.jpg", "g.gif", "v.mp4"])
  }

  func testLiveAndIconAreNotFiles() {
    XCTAssertEqual(order([att("LIVE", "l"), att("ICON", "i.png"), att("VIDEO", "v.mp4")]), ["v.mp4"])
  }

  func testFallbackReachesTheGifWhenTheImageFails() async {
    let candidates = AttachmentPlan.candidates(from: [att("IMAGE", "i.jpg"), att("GIF", "g.gif")])
    var failures: [(Int, String)] = []
    let outcome = await AttachmentPlan.firstAttachment(
      of: candidates,
      attempt: { candidate, _ -> String in
        if candidate.mediaType == "IMAGE" { throw AttachmentFailure.download(.badStatus(404)) }
        return "ok"
      },
      onFailure: { attempt, _, failure in failures.append((attempt, failure.reason)) })
    XCTAssertEqual(outcome?.attempt, 2)
    XCTAssertEqual(outcome?.candidate.mediaType, "GIF")
    XCTAssertEqual(failures.map { $0.0 }, [1])
    XCTAssertEqual(failures.map { $0.1 }, ["http-status-404"])
  }

  func testStopsAtTheFirstSuccess() async {
    let candidates = AttachmentPlan.candidates(from: [att("IMAGE", "a.jpg"), att("IMAGE", "b.jpg")])
    var tried = 0
    let outcome = await AttachmentPlan.firstAttachment(
      of: candidates, attempt: { _, _ in tried += 1; return 1 }, onFailure: { _, _, _ in })
    XCTAssertEqual(tried, 1)
    XCTAssertEqual(outcome?.attempt, 1)
  }

  func testAttemptsAreBounded() async {
    let candidates = AttachmentPlan.candidates(from: (0..<6).map { att("IMAGE", "\($0).jpg") })
    var tried = 0
    let outcome: AttachmentPlan.Outcome<Int>? = await AttachmentPlan.firstAttachment(
      of: candidates, attempt: { _, _ in tried += 1; throw AttachmentFailure.download(.timeout) },
      onFailure: { _, _, _ in })
    XCTAssertNil(outcome)
    XCTAssertEqual(tried, AttachmentPlan.maxAttempts)
  }

  func testNoNewAttemptWhenTheBudgetIsSpentAndTimeoutShrinks() async {
    let candidates = AttachmentPlan.candidates(from: [att("IMAGE", "a.jpg"), att("IMAGE", "b.jpg")])
    var clock = Date(timeIntervalSince1970: 1000)
    var timeouts: [TimeInterval] = []
    let outcome: AttachmentPlan.Outcome<Int>? = await AttachmentPlan.firstAttachment(
      of: candidates, now: { clock },
      attempt: { _, timeout in
        timeouts.append(timeout)
        clock = clock.addingTimeInterval(23)
        throw AttachmentFailure.download(.timeout)
      },
      onFailure: { _, _, _ in })
    XCTAssertNil(outcome)
    XCTAssertEqual(timeouts, [AttachmentPlan.perAttemptTimeout])
  }

  func testEveryFailureNamesItsReason() {
    XCTAssertEqual(AttachmentFailure.download(.badStatus(503)).reason, "http-status-503")
    XCTAssertEqual(AttachmentFailure.download(.tooLarge).reason, "byte-cap-exceeded")
    XCTAssertEqual(AttachmentFailure.download(.timeout).reason, "timeout")
    XCTAssertEqual(AttachmentFailure.download(.network(-1009)).reason, "network-error--1009")
    XCTAssertEqual(AttachmentFailure.unsupportedType.reason, "bad-mime-or-extension")
    XCTAssertEqual(AttachmentFailure.fileMove("x").reason, "file-move-failed: x")
    XCTAssertEqual(AttachmentFailure.attachmentInit("y").reason, "attachment-init-failed: y")
  }
}
