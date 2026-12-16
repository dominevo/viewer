import CoreGraphics
import XCTest

@testable import PushKitCore

final class CatalogIconsTests: XCTestCase {
  func testEveryCatalogEntryParsesAndDrawsSomethingInTheBox() throws {
    XCTAssertGreaterThan(CatalogIcons.paths.count, 1000)
    for (key, d) in CatalogIcons.paths {
      let segments = try SVGPath.parse(d)
      XCTAssertFalse(segments.isEmpty, key)
      // An icon may reach past the box (lucide clips it); it must still put something inside it.
      let bounds = SVGPath.cgPath(segments).boundingBoxOfPath
      XCTAssertFalse(bounds.isNull, "\(key) draws nothing")
      XCTAssertTrue(bounds.intersects(CGRect(x: 0, y: 0, width: 24, height: 24)), key)
    }
  }

  func testAKnownIconHasANonEmptyBoundingBox() throws {
    let path = try XCTUnwrap(CatalogIcons.path(for: "lightbulb"))
    let bounds = path.boundingBoxOfPath
    XCTAssertGreaterThan(bounds.width, 8)
    XCTAssertGreaterThan(bounds.height, 8)
  }

  func testTheFixedKeysTheControlsDrawWithoutAHubKeyAreInTheCatalog() {
    for key in [ControlIcon.actionKey, ControlIcon.openAppKey, ControlIcon.neutralKey] {
      XCTAssertTrue(CatalogIcons.contains(key), key)
      XCTAssertNotNil(CatalogIcons.path(for: key), key)
    }
    XCTAssertFalse(CatalogIcons.contains("from-the-future"))
    XCTAssertNil(CatalogIcons.path(for: "from-the-future"))
  }

  func testRelativeAndAbsoluteCommandsLandOnTheSamePoints() throws {
    let relative = try SVGPath.parse("m2 3l4 5h1v2z")
    let absolute = try SVGPath.parse("M2 3L6 8H7V10Z")
    XCTAssertEqual(relative, absolute)
  }

  func testCompactNumbersAndImplicitLineTos() throws {
    XCTAssertEqual(
      try SVGPath.parse("M.5.5-1-1 2 2"),
      [.move(CGPoint(x: 0.5, y: 0.5)), .line(CGPoint(x: -1, y: -1)), .line(CGPoint(x: 2, y: 2))]
    )
  }

  func testArcFlagsMayBeGluedToTheNextNumber() throws {
    let segments = try SVGPath.parse("M0 0a1 1 0 011 1")
    XCTAssertEqual(segments.last, .cubic(control1: segments.cubicControl1, control2: segments.cubicControl2, to: CGPoint(x: 1, y: 1)))
    let bounds = SVGPath.cgPath(segments).boundingBoxOfPath
    XCTAssertEqual(bounds.maxX, 1, accuracy: 0.001)
    XCTAssertEqual(bounds.minY, 0, accuracy: 0.001)
  }

  func testAFullCircleArcReachesItsFarSide() throws {
    let circle = SVGPath.cgPath(try SVGPath.parse("M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0z")).boundingBoxOfPath
    XCTAssertEqual(circle.minX, 2, accuracy: 0.01)
    XCTAssertEqual(circle.maxX, 22, accuracy: 0.01)
    XCTAssertEqual(circle.minY, 2, accuracy: 0.01)
    XCTAssertEqual(circle.maxY, 22, accuracy: 0.01)
  }

  func testAMalformedPathThrowsInsteadOfDrawingHalf() {
    XCTAssertThrowsError(try SVGPath.parse("M1")) { XCTAssertEqual($0 as? SVGPathError, .expectedNumber(offset: 2)) }
    XCTAssertThrowsError(try SVGPath.parse("L1 1")) { XCTAssertEqual($0 as? SVGPathError, .noCurrentPoint(offset: 1)) }
    XCTAssertThrowsError(try SVGPath.parse("M0 0X1")) { XCTAssertEqual($0 as? SVGPathError, .unknownCommand("X", offset: 4)) }
  }
}

private extension Array where Element == SVGPathSegment {
  var cubicControl1: CGPoint {
    if case .cubic(let c1, _, _)? = last { return c1 }
    return .zero
  }
  var cubicControl2: CGPoint {
    if case .cubic(_, let c2, _)? = last { return c2 }
    return .zero
  }
}
