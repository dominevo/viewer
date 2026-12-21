import XCTest

@testable import PushKitCore

final class MediaAttachmentPlanTests: XCTestCase {
  private func att(_ type: String, _ name: String) -> PushAttachment {
    PushAttachment(mediaType: type, value: "artifact:art_\(name)")
  }

  private func order(_ attachments: [PushAttachment]) -> [String] {
    AttachmentPlan.candidates(from: attachments).map { $0.path.replacingOccurrences(of: "artifact:art_", with: "") }
  }

  func testOnlyTheImageIsEverACandidate() {
    XCTAssertEqual(order([att("GIF", "a.gif"), att("IMAGE", "b.jpg")]), ["b.jpg"])
    XCTAssertEqual(order([att("GIF", "g.gif"), att("IMAGE", "i1.jpg"), att("VIDEO", "v.mp4"), att("IMAGE", "i2.jpg")]), ["i1.jpg", "i2.jpg"])
  }

  func testAGifAndAClipWithoutAnImageGiveNoCandidates() {
    XCTAssertEqual(order([att("GIF", "g.gif"), att("VIDEO", "v.mp4")]), [])
  }

  func testAudioIsNeverACandidate() {
    XCTAssertEqual(order([att("AUDIO", "a.m4a"), att("IMAGE", "b.jpg")]), ["b.jpg"])
    XCTAssertEqual(order([att("AUDIO", "a.m4a")]), [])
  }

  func testLiveAndIconAreNotFiles() {
    XCTAssertEqual(order([att("LIVE", "l"), att("ICON", "i.png"), att("IMAGE", "v.jpg")]), ["v.jpg"])
  }

  func testAFailedImageFallsBackToTheNextImageNeverToAGif() async {
    let candidates = AttachmentPlan.candidates(from: [att("IMAGE", "i.jpg"), att("GIF", "g.gif"), att("IMAGE", "j.jpg")])
    var failures: [(Int, String)] = []
    let outcome = await AttachmentPlan.firstAttachment(
      of: candidates,
      attempt: { candidate, _ -> String in
        if candidate.path.hasSuffix("i.jpg") { throw AttachmentFailure.download(.refused(.gone)) }
        return "ok"
      },
      onFailure: { attempt, _, failure in failures.append((attempt, failure.reason)) })
    XCTAssertEqual(outcome?.attempt, 2)
    XCTAssertEqual(outcome?.candidate.path, "artifact:art_j.jpg")
    XCTAssertEqual(failures.map { $0.1 }, ["gone"])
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
    XCTAssertEqual(AttachmentFailure.download(.refused(.failed(503, nil))).reason, "http-503")
    XCTAssertEqual(AttachmentFailure.download(.tooLarge).reason, "byte-cap-exceeded")
    XCTAssertEqual(AttachmentFailure.download(.timeout).reason, "timeout")
    XCTAssertEqual(AttachmentFailure.download(.network(-1009)).reason, "network-error--1009")
    XCTAssertEqual(AttachmentFailure.unsupportedType.reason, "bad-mime-or-extension")
    XCTAssertEqual(AttachmentFailure.fileMove("x").reason, "file-move-failed: x")
    XCTAssertEqual(AttachmentFailure.attachmentInit("y").reason, "attachment-init-failed: y")
  }
}
