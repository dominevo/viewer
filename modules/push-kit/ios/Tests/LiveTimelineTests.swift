import XCTest

@testable import PushKitCore

final class LiveTimelineTests: XCTestCase {
  private let tap = Date(timeIntervalSince1970: 1_000)
  private func at(_ ms: Int) -> Date { tap.addingTimeInterval(Double(ms) / 1000) }

  func testStepsAreRelativeToTheTapWithTheGapSincePrevious() {
    let timeline = LiveTimeline(tapAt: tap, deviceId: 7)
    _ = timeline.mark("show-live", at: at(300))
    let lines = timeline.mark("nav-commit", at: at(900))
    XCTAssertEqual(lines.count, 1)
    XCTAssertEqual(lines[0].metadata["t"], "900")
    XCTAssertEqual(lines[0].metadata["since"], "600")
    XCTAssertEqual(lines[0].metadata["deviceId"], "7")
    XCTAssertFalse(lines[0].urgent)
  }

  func testFirstFrameEndsTheOpenWithOneSummaryNamingTheSlowestGap() {
    let timeline = LiveTimeline(tapAt: tap, deviceId: 7)
    _ = timeline.mark("show-live", at: at(200))
    _ = timeline.mark("nav-redirect", at: at(500))
    _ = timeline.mark("nav-commit", at: at(900))
    _ = timeline.mark("offer-sent", at: at(1500), detail: ["target": "auto-low"])
    _ = timeline.mark("answer-received", at: at(2000))
    _ = timeline.mark("ice-connected", at: at(6500), detail: ["pair": "relay"])
    let lines = timeline.mark("first-frame", at: at(7000), detail: ["width": "640", "height": "360"])
    XCTAssertEqual(lines.map(\.message), ["live step", "live open summary"])
    let summary = lines[1].metadata
    XCTAssertEqual(summary["outcome"], "playing")
    XCTAssertEqual(summary["total"], "7000")
    XCTAssertEqual(summary["t_show_live"], "200")
    XCTAssertEqual(summary["t_ice_connected"], "6500")
    XCTAssertEqual(summary["slowest"], "answer-received>ice-connected")
    XCTAssertEqual(summary["slowestMs"], "4500")
    XCTAssertEqual(summary["redirects"], "1")
    XCTAssertEqual(summary["offer_sent_target"], "auto-low")
    XCTAssertEqual(summary["ice_connected_pair"], "relay")
    XCTAssertEqual(summary["first_frame_width"], "640")
    XCTAssertTrue(lines[1].urgent)
    XCTAssertTrue(timeline.isFinished)
  }

  func testNothingIsRecordedAfterTheSummary() {
    let timeline = LiveTimeline(tapAt: tap)
    _ = timeline.mark("first-frame", at: at(100))
    XCTAssertTrue(timeline.mark("ice-connected", at: at(200)).isEmpty)
    XCTAssertNil(timeline.abandon(at: at(300)))
  }

  func testFailuresAndRetriesAreCountedAndAFailureLineIsUrgent() {
    let timeline = LiveTimeline(tapAt: tap)
    let failure = timeline.mark("failure", at: at(400), detail: ["step": "offer", "reason": "TypeError:network"])
    XCTAssertTrue(failure[0].urgent)
    _ = timeline.mark("retry", at: at(900), detail: ["attempt": "2"])
    let summary = timeline.mark("first-frame", at: at(1200))[1].metadata
    XCTAssertEqual(summary["failures"], "1")
    XCTAssertEqual(summary["retries"], "1")
    XCTAssertEqual(summary["lastFailure"], "offer")
  }

  func testAbandonedOpenSaysHowFarItGot() {
    let timeline = LiveTimeline(tapAt: tap)
    _ = timeline.mark("nav-commit", at: at(800))
    let abandoned = timeline.abandon(at: at(5000))
    XCTAssertEqual(abandoned?.metadata["outcome"], "abandoned")
    XCTAssertEqual(abandoned?.metadata["total"], "5000")
    XCTAssertEqual(abandoned?.metadata["slowest"], "nav-commit>end")
    let failed = LiveTimeline(tapAt: tap)
    _ = failed.mark("failure", at: at(10), detail: ["step": "nav"])
    XCTAssertEqual(failed.abandon(at: at(20))?.metadata["outcome"], "failed")
  }

  func testPageStepParsesAndDropsUnknownDetailAndLongValues() {
    let body: [String: Any] = [
      "step": "ice-connected", "at": 1_000_500.0, "deviceId": 7,
      "detail": ["pair": "relay", "url": "https://hub.example.com/x", "width": 640, "reason": String(repeating: "a", count: 200)],
    ]
    let step = LiveTimeline.parse(body)
    XCTAssertEqual(step?.step, "ice-connected")
    XCTAssertEqual(step?.deviceId, 7)
    XCTAssertEqual(step?.detail["pair"], "relay")
    XCTAssertEqual(step?.detail["width"], "640")
    XCTAssertNil(step?.detail["url"])
    XCTAssertEqual(step?.detail["reason"]?.count, 60)
    XCTAssertEqual(step.map { Int($0.at.timeIntervalSince1970 * 1000) }, 1_000_500)
  }

  func testPageStepRefusesUnknownStepsAndBadClocks() {
    XCTAssertNil(LiveTimeline.parse(["step": "nope", "at": 5.0]))
    XCTAssertNil(LiveTimeline.parse(["step": "first-frame"]))
    XCTAssertNil(LiveTimeline.parse(["step": "first-frame", "at": true]))
    XCTAssertNil(LiveTimeline.parse(["step": "first-frame", "at": Double.nan]))
    XCTAssertNil(LiveTimeline.parse("x"))
  }

  func testDeviceIdFromGrantPath() {
    XCTAssertEqual(LiveTimeline.deviceId(fromGrantPath: "live/42/abc"), 42)
    XCTAssertNil(LiveTimeline.deviceId(fromGrantPath: "media/42/still"))
    XCTAssertNil(LiveTimeline.deviceId(fromGrantPath: "live/x/abc"))
  }

  func testPageDeviceIdFillsInWhenNativeDidNotKnowIt() {
    let timeline = LiveTimeline(tapAt: tap)
    XCTAssertNil(timeline.mark("nav-commit", at: at(10))[0].metadata["deviceId"])
    XCTAssertEqual(timeline.mark("offer-sent", at: at(20), deviceId: 9)[0].metadata["deviceId"], "9")
  }
}
