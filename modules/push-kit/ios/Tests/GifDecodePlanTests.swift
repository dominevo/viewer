import XCTest

@testable import PushKitCore

final class GifDecodePlanTests: XCTestCase {
  func testALongGifIsCappedAndSpreadOverTheWholeClip() {
    let plan = GifDecodePlan(sourceFrameCount: 300, width: 640, height: 360)
    XCTAssertEqual(plan.frameIndices.count, GifDecodePlan.maxFrames)
    XCTAssertEqual(plan.frameIndices.first, 0)
    XCTAssertEqual(plan.frameIndices, plan.frameIndices.sorted())
    XCTAssertEqual(Set(plan.frameIndices).count, plan.frameIndices.count)
    XCTAssertLessThan(plan.frameIndices.last ?? 0, 300)
    // Not just the first second: the last kept frame comes from the tail of the clip.
    XCTAssertGreaterThan(plan.frameIndices.last ?? 0, 250)
  }

  func testAShortGifKeepsEveryFrame() {
    let plan = GifDecodePlan(sourceFrameCount: 12, width: 320, height: 240)
    XCTAssertEqual(plan.frameIndices, Array(0..<12))
  }

  func testTheLongestSideIsCapped() {
    XCTAssertEqual(GifDecodePlan(sourceFrameCount: 10, width: 4000, height: 3000).maxPixelSize, 480)
    XCTAssertEqual(GifDecodePlan(sourceFrameCount: 10, width: 200, height: 100).maxPixelSize, 200)
  }

  func testDecodedMemoryStaysInsideTheBudgetForAnySource() {
    for (w, h) in [(4000, 4000), (1920, 1080), (480, 480), (10000, 50), (64, 64)] {
      for frames in [1, 2, 29, 30, 31, 500] {
        let plan = GifDecodePlan(sourceFrameCount: frames, width: w, height: h)
        XCTAssertLessThanOrEqual(plan.decodedBytes(width: w, height: h), GifDecodePlan.byteBudget, "\(w)x\(h) x\(frames)")
        XCTAssertGreaterThanOrEqual(plan.maxPixelSize, 1)
      }
    }
  }

  func testNoFramesNoPlan() {
    XCTAssertEqual(GifDecodePlan(sourceFrameCount: 0, width: 100, height: 100).frameIndices, [])
  }
}
