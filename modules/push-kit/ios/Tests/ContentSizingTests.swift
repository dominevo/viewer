import XCTest

@testable import PushKitCore

final class ContentSizingTests: XCTestCase {
  func testPictureKeepsItsRatioWithinTheBounds() {
    XCTAssertEqual(ContentSizing.mediaHeight(kind: .image, width: 400, imageSize: (1600, 900)), 225, accuracy: 0.01)
    XCTAssertEqual(ContentSizing.mediaHeight(kind: .image, width: 400, imageSize: (1000, 100)), 120)
    XCTAssertEqual(ContentSizing.mediaHeight(kind: .gif, width: 400, imageSize: (100, 1000)), 360)
  }

  func testFourColumnsBecomeTwoOnlyWhereTheyAreTooNarrow() {
    XCTAssertEqual(DrawBox.evenColumns(4, width: 168, spacing: 8), 2, "the smallest watch")
    XCTAssertEqual(DrawBox.evenColumns(4, width: 197, spacing: 8), 2, "the largest watch")
    XCTAssertEqual(DrawBox.evenColumns(4, width: 294, spacing: 8), 4, "the narrowest phone")
    XCTAssertEqual(DrawBox.evenColumns(3, width: 168, spacing: 8), 3)
    XCTAssertEqual(DrawBox.evenColumns(5, width: 168, spacing: 8), 3)
    XCTAssertEqual(DrawBox.evenColumns(4, width: 0, spacing: 8), 4, "a width not measured yet")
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

extension ContentSizingTests {
  func testAPartStillLoadingContributesItsReservedHeight() {
    XCTAssertEqual(ContentSizing.height(of: .loading(reserved: 225, observed: 0), waited: 0), 225)
    // A pane measuring less than its reservation (the 200 pt stand-in) does not shrink the container.
    XCTAssertEqual(ContentSizing.height(of: .loading(reserved: 225, observed: 200), waited: 3), 225)
    XCTAssertEqual(ContentSizing.height(of: .loading(reserved: 225, observed: 300), waited: 3), 300)
  }

  func testALoadedPartContributesItsRealHeightEvenBelowTheReservation() {
    XCTAssertEqual(ContentSizing.height(of: .loaded(120), waited: 1), 120)
  }

  func testAFailedOrHiddenPartContributesNothing() {
    XCTAssertNil(ContentSizing.height(of: .failed, waited: 0))
    XCTAssertNil(ContentSizing.height(of: .hidden, waited: 0))
  }

  func testAnUnresolvedReservationIsDroppedAfterTheTimeout() {
    let timeout = ContentSizing.reservationTimeout
    XCTAssertEqual(ContentSizing.height(of: .loading(reserved: 64, observed: 0), waited: timeout - 0.1), 64)
    XCTAssertNil(ContentSizing.height(of: .loading(reserved: 64, observed: 0), waited: timeout))
    XCTAssertEqual(ContentSizing.height(of: .loading(reserved: 225, observed: 200), waited: timeout), 200)
  }

  func testTheContainerOpensAtItsFinalHeightWhenEveryPartIsReserved() {
    let reserved: [ContentSizing.PartState] = [
      .loaded(60), .loading(reserved: 225, observed: 0), .loaded(88), .loading(reserved: 64, observed: 0),
    ]
    let settled: [ContentSizing.PartState] = [.loaded(60), .loaded(225), .loaded(88), .loaded(64)]
    XCTAssertEqual(
      ContentSizing.totalHeight(states: reserved, waited: 0), ContentSizing.totalHeight(states: settled, waited: 0))
    // Without the reservation (the old behaviour) the open was shorter by the media and the chips.
    XCTAssertEqual(ContentSizing.totalHeight(parts: [60, nil, 88, nil]), 60 + 88 + 8 + 8)
  }

  func testReservedMediaHeightIsSixteenByNineBounded() {
    XCTAssertEqual(ContentSizing.reservedMediaHeight(width: 320), 180)
    XCTAssertEqual(ContentSizing.reservedMediaHeight(width: 1000), 360)
  }
}
