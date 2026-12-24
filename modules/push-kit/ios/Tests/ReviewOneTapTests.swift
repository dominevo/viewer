import CoreGraphics
import ImageIO
import XCTest

@testable import PushKitCore

/// What the watch's one-object, one-tap review adds to the shared review logic.
final class ReviewOneTapTests: XCTestCase {
  private func state(_ boxes: [ReviewBox] = [ReviewFixtures.box("b1"), ReviewFixtures.box("b2", "animal")]) -> ReviewState {
    ReviewState(review: ReviewFixtures.set(boxes, subject: "b1"))
  }

  // MARK: answering

  func testATapSendsAtOnceOnlyTheBoxOnScreen() throws {
    // A choice left on the other box (its own send failed) does not travel with this one.
    let held = state().selecting("b2").choosing("wrong").selecting("b1")
    let started = try XCTUnwrap(held.answering("correct"))
    XCTAssertEqual(started.answers, [ReviewAnswerChoice(boxID: "b1", answerID: "correct")])
    XCTAssertTrue(started.state.sending)
  }

  func testASecondTapWhileSendingSendsNothing() throws {
    let started = try XCTUnwrap(state().answering("correct"))
    XCTAssertNil(started.state.answering("correct"))
    XCTAssertNil(started.state.answering("wrong"))
  }

  func testTheSameAnswerAfterAFailedSendIsARepeatNotATakeBack() throws {
    let failed = try XCTUnwrap(state().answering("correct")).state.finishing(.notSent)
    XCTAssertTrue(failed.notSent)
    XCTAssertFalse(failed.isAnswered("b1"))
    XCTAssertEqual(failed.answering("correct")?.answers, [ReviewAnswerChoice(boxID: "b1", answerID: "correct")])
  }

  func testAnAnsweredBoxAnUnlistedAnswerAndAnExpiredSetSendNothing() throws {
    let saved = try XCTUnwrap(state().answering("correct")).state.finishing(
      .results([ReviewResultEntry(boxID: "b1", result: .saved)]))
    XCTAssertNil(saved.answering("wrong"))
    XCTAssertNil(state().answering("not-listed"))
    XCTAssertNil(try XCTUnwrap(state().answering("correct")).state.finishing(.unavailable).answering("correct"))
  }

  // MARK: reading an answer with a transport of one's own

  func testAnAnswerIsJudgedTheSameWithAnyTransport() {
    func body(_ status: Int?, _ reason: String = "", overCap: Bool = false) -> Swift.Result<Data, ReviewClient.LoadFailure> {
      ReviewClient.body(of: LiveGrant.Response(status: status, body: Data(#"{"reason":"\#(reason)"}"#.utf8), overCap: overCap))
    }
    XCTAssertEqual(body(401, "scope"), .failure(.unauthorized))
    XCTAssertEqual(body(404), .failure(.gone))
    XCTAssertEqual(body(403, "no-access"), .failure(.refused("no-access")))
    XCTAssertEqual(body(409, "camera-gone"), .failure(.refused("camera-gone")))
    XCTAssertEqual(body(409, "camera-disabled"), .failure(.refused("camera-disabled")))
    XCTAssertEqual(body(nil), .failure(.unavailable("network")))
    XCTAssertEqual(body(200, overCap: true), .failure(.unavailable("too-large")))
    guard case .failure(.unavailable) = body(503) else { return XCTFail("a 503 is worth a retry") }
  }

  func testOnlyAReadableResultCountsAsAnAnswerFromTheHub() {
    XCTAssertEqual(ReviewClient.outcome(from: .success(Data("nope".utf8))), .notSent)
    XCTAssertEqual(ReviewClient.outcome(from: .failure(.unavailable("network"))), .notSent)
    XCTAssertEqual(ReviewClient.outcome(from: .failure(.gone)), .unavailable)
    XCTAssertEqual(ReviewClient.outcome(from: .failure(.rejected("bad"))), .refused)
    XCTAssertEqual(
      ReviewClient.outcome(from: .success(Data(#"{"results":[{"boxId":"b1","status":"saved"}]}"#.utf8))),
      .results([ReviewResultEntry(boxID: "b1", result: .saved)]))
  }

  // MARK: the crop

  private func assertInside(_ box: ReviewBBox, _ crop: ReviewBBox, line: UInt = #line) {
    let e = 1e-9
    XCTAssertGreaterThanOrEqual(box.x, crop.x - e, line: line)
    XCTAssertGreaterThanOrEqual(box.y, crop.y - e, line: line)
    XCTAssertLessThanOrEqual(box.x + box.w, crop.x + crop.w + e, line: line)
    XCTAssertLessThanOrEqual(box.y + box.h, crop.y + crop.h + e, line: line)
    XCTAssertGreaterThanOrEqual(crop.x, -e, line: line)
    XCTAssertGreaterThanOrEqual(crop.y, -e, line: line)
    XCTAssertLessThanOrEqual(crop.x + crop.w, 1 + e, line: line)
    XCTAssertLessThanOrEqual(crop.y + crop.h, 1 + e, line: line)
  }

  private func crop(_ box: ReviewBBox) -> ReviewBBox {
    ReviewGeometry.crop(around: box, imageWidth: 1600, imageHeight: 900, aspect: 2)
  }

  func testTheCropHoldsTheWholeBoxInsideTheFrameAndCentresIt() {
    let middle = ReviewBBox(x: 0.45, y: 0.3, w: 0.1, h: 0.4)
    let around = crop(middle)
    assertInside(middle, around)
    XCTAssertEqual(around.x + around.w / 2, 0.5, accuracy: 1e-9)
    XCTAssertEqual(around.y + around.h / 2, 0.5, accuracy: 1e-9)
    XCTAssertEqual(around.w * 1600 / (around.h * 900), 2, accuracy: 1e-9)
    XCTAssertGreaterThan(around.h, middle.h)
  }

  func testABoxInACornerAWideOneAndTheWholeFrameStayWhole() {
    for box in [
      ReviewBBox(x: 0, y: 0, w: 0.05, h: 0.1), ReviewBBox(x: 0.9, y: 0.8, w: 0.1, h: 0.2),
      ReviewBBox(x: 0.1, y: 0.4, w: 0.8, h: 0.1), ReviewBBox(x: 0, y: 0, w: 1, h: 1),
    ] { assertInside(box, crop(box)) }
  }

  func testATinyBoxKeepsSomeOfItsSurroundings() {
    XCTAssertEqual(crop(ReviewBBox(x: 0.5, y: 0.5, w: 0.01, h: 0.01)).h, 0.35, accuracy: 1e-9)
  }

  func testBoxesAreLaidOutOverTheCrop() {
    let part = ReviewBBox(x: 0.25, y: 0.5, w: 0.5, h: 0.25)
    let frame = ReviewGeometry.frameRect(crop: part, in: ReviewRect(x: 0, y: 0, width: 200, height: 100))
    XCTAssertEqual(ReviewGeometry.viewRect(of: part, in: frame), ReviewRect(x: 0, y: 0, width: 200, height: 100))
    XCTAssertEqual(
      ReviewGeometry.viewRect(of: ReviewBBox(x: 0.5, y: 0.5, w: 0.25, h: 0.25), in: frame),
      ReviewRect(x: 100, y: 0, width: 100, height: 100))
  }

  // MARK: the picture

  func testAPictureIsDecodedBoundedAndJunkIsAnError() throws {
    let context = try XCTUnwrap(
      CGContext(
        data: nil, width: 400, height: 200, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
    let data = NSMutableData()
    let target = try XCTUnwrap(CGImageDestinationCreateWithData(data, "public.png" as CFString, 1, nil))
    CGImageDestinationAddImage(target, try XCTUnwrap(context.makeImage()), nil)
    XCTAssertTrue(CGImageDestinationFinalize(target))
    let image = try ReviewPicture.decode(data as Data, maxSide: 100).get()
    XCTAssertEqual([image.width, image.height], [100, 50])
    guard case .failure(.unavailable("bad-image")) = ReviewPicture.decode(Data("junk".utf8), maxSide: 100) else {
      return XCTFail("junk is not a picture")
    }
  }
}
