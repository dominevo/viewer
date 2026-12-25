import CoreGraphics
import XCTest

@testable import PushKitCore

final class ReviewZoneNamesTests: XCTestCase {
  private let picture = ReviewRect(x: 0, y: 10, width: 390, height: 220)

  private func name(_ points: [(Double, Double)], width: Double = 70, height: Double = 20) -> ReviewZoneNames.Name {
    ReviewZoneNames.Name(outline: points.map { ReviewPoint(x: $0.0, y: $0.1) }, width: width, height: height)
  }

  private func centre(_ rect: ReviewRect) -> CGPoint { CGPoint(x: rect.x + rect.width / 2, y: rect.y + rect.height / 2) }

  private func isInside(_ point: CGPoint, _ name: ReviewZoneNames.Name) -> Bool {
    let path = CGMutablePath()
    path.addLines(between: name.outline.map { CGPoint(x: $0.x, y: $0.y) })
    path.closeSubpath()
    return path.contains(point, using: .evenOdd)
  }

  func testTheNameIsInTheMiddleOfAPlainZone() throws {
    let zone = name([(100, 50), (300, 50), (300, 150), (100, 150)])
    let pill = try XCTUnwrap(ReviewZoneNames.place([zone], in: picture)[0])
    XCTAssertEqual(centre(pill).x, 200, accuracy: 1)
    XCTAssertEqual(centre(pill).y, 100, accuracy: 1)
  }

  func testAConcaveZoneHasItsNameInsideAndNotInTheNotch() throws {
    // A thick U: its centre of mass is in the notch.
    let zone = name([(50, 20), (110, 20), (110, 160), (250, 160), (250, 20), (310, 20), (310, 200), (50, 200)], width: 50)
    XCTAssertFalse(isInside(CGPoint(x: 180, y: 100), zone))
    let pill = try XCTUnwrap(ReviewZoneNames.place([zone], in: picture)[0])
    XCTAssertTrue(isInside(centre(pill), zone))
    for corner in [(pill.x, pill.y), (pill.x + pill.width, pill.y + pill.height)] {
      XCTAssertTrue(isInside(CGPoint(x: corner.0, y: corner.1), zone), "the whole pill, there is room for it")
    }
  }

  func testANameIsNeverCutByTheEdgeOfThePicture() throws {
    // A strip thinner than half a pill along each edge, and a corner.
    for zone in [
      name([(0, 60), (12, 60), (12, 200), (0, 200)]), name([(378, 60), (390, 60), (390, 200), (378, 200)]),
      name([(100, 10), (300, 10), (300, 14), (100, 14)]), name([(380, 220), (390, 220), (390, 230)]),
    ] {
      let pill = try XCTUnwrap(ReviewZoneNames.place([zone], in: picture)[0])
      XCTAssertTrue(picture.contains(pill), "\(pill)")
    }
  }

  func testNamesOfZonesOnTopOfEachOtherDoNotCoverEachOther() throws {
    let zone = name([(100, 50), (200, 50), (200, 100), (100, 100)])
    let pills = ReviewZoneNames.place(Array(repeating: zone, count: 6), in: picture).compactMap { $0 }
    XCTAssertEqual(pills.count, 6)
    for (index, pill) in pills.enumerated() {
      XCTAssertTrue(picture.contains(pill))
      for other in pills[(index + 1)...] { XCTAssertFalse(pill.overlaps(other), "\(pill) \(other)") }
    }
  }

  func testASecondNameInTheSameZoneIsRightOverOrUnderTheFirst() throws {
    let zone = name([(290, 70), (388, 70), (388, 120), (290, 120)], width: 80)
    let pills = try ReviewZoneNames.place([zone, zone], in: picture).map { try XCTUnwrap($0) }
    XCTAssertEqual(centre(pills[0]).x, centre(pills[1]).x, accuracy: 2, "not off to one side")
  }

  func testTheSmallZoneInsideABigOneKeepsItsMiddle() throws {
    let big = name([(0, 10), (390, 10), (390, 230), (0, 230)]), small = name([(150, 95), (240, 95), (240, 145), (150, 145)])
    let pills = ReviewZoneNames.place([big, small], in: picture)
    XCTAssertEqual(centre(try XCTUnwrap(pills[1])).x, 195, accuracy: 1)
    XCTAssertFalse(try XCTUnwrap(pills[0]).overlaps(try XCTUnwrap(pills[1])))
  }

  func testANameKeepsOffTheObjectsWhenItsZoneHasRoomElsewhere() throws {
    let zone = name([(50, 30), (350, 30), (350, 210), (50, 210)])
    let person = ReviewRect(x: 170, y: 70, width: 60, height: 110)
    XCTAssertTrue(try XCTUnwrap(ReviewZoneNames.place([zone], in: picture)[0]).overlaps(person), "in the middle without it")
    XCTAssertFalse(try XCTUnwrap(ReviewZoneNames.place([zone], in: picture, avoiding: [person])[0]).overlaps(person))
    XCTAssertNotNil(ReviewZoneNames.place([zone], in: picture, avoiding: [picture])[0], "named all the same when they fill it")
  }

  func testAZoneWithNoAreaIsNamedAndANameWiderThanThePictureIsNot() {
    XCTAssertNotNil(ReviewZoneNames.place([name([(50, 50), (90, 50), (70, 50)])], in: picture)[0])
    XCTAssertNil(ReviewZoneNames.place([name([(0, 10), (390, 10), (390, 230)], width: 400)], in: picture)[0])
  }
}
