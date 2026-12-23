import XCTest

@testable import PushKitCore

/// The text scale of the content area (planning#1502): the user's own, lowered to the largest value at which the whole
/// content fits the cap, never below 1. The search is a fixed small list of steps over a measure the host supplies.
final class ContentScaleFitTests: XCTestCase {
  private let cap = NotificationContentLimits.maxHeight

  private func fit(_ user: Double, calls: inout Int, measure: (Double) -> Double) -> NotificationContentLimits.ScaleFit {
    var count = 0
    let result = NotificationContentLimits.fit(userScale: user) { scale in
      count += 1
      return measure(scale)
    }
    calls = count
    return result
  }

  func testContentThatFitsKeepsTheFullUserScaleAfterOneMeasure() {
    var calls = 0
    let result = fit(1.5, calls: &calls) { _ in 100 }
    XCTAssertEqual(result, .init(scale: 1.5, points: 150, clipped: false))
    XCTAssertEqual(calls, 1)
  }

  func testTheDefaultSizeIsMeasuredOnce() {
    var calls = 0
    XCTAssertEqual(fit(1, calls: &calls) { _ in 200 }, .init(scale: 1, points: 200, clipped: false))
    XCTAssertEqual(calls, 1, "nothing to lower it to")
    XCTAssertEqual(fit(0.8, calls: &calls) { _ in 200 }.scale, 1, "below 1 reads as 1")
  }

  func testTallContentShrinksToTheLargestScaleThatFits() throws {
    var calls = 0
    let result = fit(2, calls: &calls) { _ in 200 }
    XCTAssertFalse(result.clipped)
    XCTAssertEqual(result.scale, 1.75, accuracy: 1e-9, "200 x 1.8 is the limit; the steps land on 1.75")
    XCTAssertEqual(result.points, 350, accuracy: 1e-9)
    XCTAssertGreaterThan(calls, 1)
  }

  func testAHeightThatDoesNotGrowWithTheScaleStillFindsTheLargestFit() {
    // Text wraps at width / scale: the natural height falls as the scale falls, and not in proportion.
    var calls = 0
    let result = fit(2, calls: &calls) { 120 + 60 * $0 }
    XCTAssertFalse(result.clipped)
    XCTAssertLessThanOrEqual(result.points, cap)
    let next = result.scale + 0.125
    if next <= 2 { XCTAssertGreaterThan((120 + 60 * next) * next, cap, "a larger step would not fit") }
  }

  func testContentTooTallEvenAtTheFloorIsClippedAtTheCapAtScaleOne() {
    var calls = 0
    let result = fit(2, calls: &calls) { _ in 400 }
    XCTAssertEqual(result, .init(scale: 1, points: cap, clipped: true))
    XCTAssertLessThanOrEqual(calls, NotificationContentLimits.scaleSteps + 1, "a bounded search")
  }

  func testExactlyTheCapAtTheFloorIsNotClipped() {
    var calls = 0
    XCTAssertEqual(fit(2, calls: &calls) { _ in cap }, .init(scale: 1, points: cap, clipped: false))
    XCTAssertEqual(fit(1, calls: &calls) { _ in cap + 0.5 }, .init(scale: 1, points: cap, clipped: true))
  }

  func testAMeasureThatIsNotAHeightReadsAsNoRoomAndNeverLoops() {
    var calls = 0
    for bad in [Double.nan, 0, -5] {
      XCTAssertEqual(fit(2, calls: &calls) { _ in bad }, .init(scale: 2, points: 0, clipped: false), "\(bad)")
      XCTAssertEqual(calls, 1)
    }
    XCTAssertEqual(fit(2, calls: &calls) { _ in .infinity }, .init(scale: 1, points: cap, clipped: true))
    XCTAssertLessThanOrEqual(calls, NotificationContentLimits.scaleSteps + 1)
  }

  func testTheUserScaleIsBoundedLikeTheTextScale() {
    var calls = 0
    XCTAssertEqual(fit(5, calls: &calls) { _ in 100 }.scale, NotificationContentLimits.maxTextScale)
    XCTAssertEqual(fit(.nan, calls: &calls) { _ in 100 }.scale, 1)
    XCTAssertEqual(fit(.infinity, calls: &calls) { _ in 100 }.scale, NotificationContentLimits.maxTextScale)
  }
}
