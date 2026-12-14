import XCTest

@testable import PushKitCore

final class ContentSizingTests: XCTestCase {
  func testPictureKeepsItsRatioWithinTheBounds() {
    XCTAssertEqual(ContentSizing.mediaHeight(kind: .image, width: 400, imageSize: (1600, 900)), 225, accuracy: 0.01)
    XCTAssertEqual(ContentSizing.mediaHeight(kind: .image, width: 400, imageSize: (1000, 100)), 120)
    XCTAssertEqual(ContentSizing.mediaHeight(kind: .gif, width: 400, imageSize: (100, 1000)), 360)
  }

  func testNoPictureYetStillGetsRoom() {
    XCTAssertEqual(ContentSizing.mediaHeight(kind: .image, width: 400, imageSize: nil), 200)
    XCTAssertEqual(ContentSizing.mediaHeight(kind: .image, width: 400, imageSize: (0, 0)), 200)
  }

  func testVideoLiveAudioAndNothing() {
    XCTAssertEqual(ContentSizing.mediaHeight(kind: .video, width: 320, imageSize: nil), 180)
    XCTAssertEqual(ContentSizing.mediaHeight(kind: .live, width: 1000, imageSize: nil), 360)
    XCTAssertEqual(ContentSizing.mediaHeight(kind: .audio, width: 320, imageSize: nil), 96)
    XCTAssertEqual(ContentSizing.mediaHeight(kind: nil, width: 320, imageSize: nil), 0)
  }

  func testTotalAddsGapsOnlyBetweenShownPartsAndPadsTheBottom() {
    // header 60, media 200, strip hidden, chips 40: three gaps are two, plus the bottom padding.
    XCTAssertEqual(ContentSizing.totalHeight(parts: [60, 200, nil, 40]), 300 + 2 * 8 + 8)
    XCTAssertEqual(ContentSizing.totalHeight(parts: [60, 0, nil]), 60 + 8)
  }

  func testNothingShownIsZero() {
    XCTAssertEqual(ContentSizing.totalHeight(parts: [nil, 0]), 0)
    XCTAssertEqual(ContentSizing.totalHeight(parts: []), 0)
  }
}

extension ContentSizingTests {
  func testGapAndPaddingAreTheSharedConstants() {
    // The controller's stack spacing is `ContentSizing.spacing`; two parts add exactly one gap and the padding.
    XCTAssertEqual(
      ContentSizing.totalHeight(parts: [10, 10]), 20 + ContentSizing.spacing + ContentSizing.bottomPadding)
  }
}
