import CoreGraphics
import XCTest

@testable import PushKitCore

/// The notified subject's path in the review set (planning#1499): read as tolerantly as the zones.
final class ReviewPathDecodeTests: XCTestCase {
  private func decode(path: String?) throws -> ReviewSet {
    let member = path.map { #","path":\#($0)"# } ?? ""
    let json =
      #"{"v":1,"frame":{"path":"review/dlv_AbCdEfGhIjKlMnOpQrStUv/frame","width":10,"height":10},"subjectBoxId":"a","boxes":["#
      + #"{"id":"a","class":"c","bbox":{"x":0,"y":0,"w":0.1,"h":0.1},"answers":[{"id":"x","text":"X"}]}]"# + member + "}"
    return try XCTUnwrap(ReviewSetDecoder.decode(Data(json.utf8), reference: ReviewFixtures.path))
  }

  func testThePathIsReadOldestFirst() throws {
    XCTAssertEqual(
      try decode(path: "[[0.1,0.2],[0.3051,0.4],[1,0]]").path,
      [ReviewPoint(x: 0.1, y: 0.2), ReviewPoint(x: 0.3051, y: 0.4), ReviewPoint(x: 1, y: 0)])
  }

  func testASetWithoutAPathHasNone() throws {
    XCTAssertEqual(try decode(path: nil).path, [])
  }

  func testABadPointIsDroppedAlone() throws {
    let set = try decode(path: #"[[0.1,0.1],"junk",[0.2],[0.2,0.2,0.2],[null,0.2],[true,0.2],["0.2",0.2],{"x":0.2,"y":0.2},[0.9,0.9]]"#)
    XCTAssertEqual(set.path, [ReviewPoint(x: 0.1, y: 0.1), ReviewPoint(x: 0.9, y: 0.9)])
    XCTAssertEqual(set.boxes.map(\.id), ["a"])
  }

  func testACoordinateOutsideTheFrameIsClamped() throws {
    XCTAssertEqual(try decode(path: "[[-0.5,0.5],[2,1.01]]").path, [ReviewPoint(x: 0, y: 0.5), ReviewPoint(x: 1, y: 1)])
  }

  func testFewerThanTwoUsablePointsIsNoPathAndTheSetStays() throws {
    for path in ["[]", "[[0.1,0.1]]", "[[0.1,0.1],[0.2]]"] {
      let set = try decode(path: path)
      XCTAssertEqual(set.path, [], path)
      XCTAssertEqual(set.boxes.count, 1, path)
    }
  }

  func testAPathOfAnotherTypeIsNoPathAndTheSetStays() throws {
    for path in ["null", "7", "true", #""0.1,0.2""#, #"{"points":[[0.1,0.1],[0.2,0.2]]}"#, "[0.1,0.1,0.2,0.2]"] {
      let set = try decode(path: path)
      XCTAssertEqual(set.path, [], path)
      XCTAssertEqual(set.boxes.count, 1, path)
    }
  }

  func testALongerPathIsThinnedToTheBoundKeepingItsEndsAndOrder() throws {
    let bound = ReviewSetDecoder.maxPathPoints
    for count in [bound, bound + 1, 1000] {
      let points = (0..<count).map { ReviewPoint(x: Double($0) / Double(count), y: 0.5) }
      let json = "[" + points.map { "[\($0.x),\($0.y)]" }.joined(separator: ",") + "]"
      let path = try decode(path: json).path
      XCTAssertEqual(path.count, bound, "\(count)")
      XCTAssertEqual(path.first, points.first, "\(count)")
      XCTAssertEqual(path.last, points.last, "\(count)")
      XCTAssertTrue(zip(path, path.dropFirst()).allSatisfy { $0.x < $1.x }, "\(count)")
    }
  }

  func testTheSetOverAnotherFrameKeepsThePath() throws {
    let set = try decode(path: "[[0.1,0.2],[0.3,0.4]]")
    let other = set.with(frame: ReviewFrame(path: try XCTUnwrap(set.frame).path, width: 20, height: 10))
    XCTAssertEqual(other.frame?.width, 20)
    XCTAssertEqual(other.path, set.path)
    XCTAssertEqual(other.path.count, 2)
  }
}

/// The path after the picture: the same reading as `path`, on its own field.
final class ReviewPathAfterDecodeTests: XCTestCase {
  private func decode(_ members: String) throws -> ReviewSet {
    let json =
      #"{"v":1,"frame":{"path":"\#(ReviewFixtures.path)/frame","width":10,"height":10},"subjectBoxId":"a","boxes":["#
      + #"{"id":"a","class":"c","bbox":{"x":0,"y":0,"w":0.1,"h":0.1},"answers":[{"id":"x","text":"X"}]}]"# + members + "}"
    return try XCTUnwrap(ReviewSetDecoder.decode(Data(json.utf8), reference: ReviewFixtures.path))
  }

  func testItIsReadBesideThePathAndAloneAndNeverMixedWithIt() throws {
    let both = try decode(#","path":[[0.1,0.1],[0.2,0.2]],"pathAfter":[[0.2,0.2],[0.3,0.3]]"#)
    XCTAssertEqual(both.path, [ReviewPoint(x: 0.1, y: 0.1), ReviewPoint(x: 0.2, y: 0.2)])
    XCTAssertEqual(both.pathAfter, [ReviewPoint(x: 0.2, y: 0.2), ReviewPoint(x: 0.3, y: 0.3)])
    let alone = try decode(#","pathAfter":[[0.05,0.05],[0.3,0.3]]"#)
    XCTAssertEqual(alone.path, [])
    XCTAssertEqual(alone.pathAfter.count, 2)
    XCTAssertEqual(try decode(#","path":[[0.1,0.1],[0.2,0.2]]"#).pathAfter, [])
    XCTAssertEqual(try decode(#","pathAfter":[[0.1,0.1]]"#).pathAfter, [])
    XCTAssertEqual(try alone.with(frame: XCTUnwrap(both.frame)).pathAfter, alone.pathAfter)
  }

  func testALongOneIsThinnedKeepingItsEnds() throws {
    let points = (0..<500).map { "[\(Double($0) / 499),0.5]" }.joined(separator: ",")
    let after = try decode(#","pathAfter":[\#(points)]"#).pathAfter
    XCTAssertEqual(after.count, ReviewSetDecoder.maxPathPoints)
    XCTAssertEqual(after.first?.x, 0)
    XCTAssertEqual(after.last?.x, 1)
  }
}

/// The drawing both surfaces use, read back as pixels.
final class ReviewPathDrawingTests: XCTestCase {
  private struct Pixel: Equatable {
    let red: Int
    let green: Int
    let blue: Int
  }

  private let side = 100
  private let line = CGColor(srgbRed: 1, green: 0, blue: 0, alpha: 1)

  /// `path` over a plain `ground`, read with the origin at the top left like the views draw.
  private func render(_ path: [ReviewPoint], after: [ReviewPoint] = [], in frame: ReviewRect, ground: CGFloat) throws -> (Double, Double) -> Pixel {
    let context = try XCTUnwrap(
      CGContext(
        data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4, space: XCTUnwrap(CGColorSpace(name: CGColorSpace.sRGB)),
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
    context.setFillColor(CGColor(srgbRed: ground, green: ground, blue: ground, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: side, height: side))
    context.translateBy(x: 0, y: CGFloat(side))
    context.scaleBy(x: 1, y: -1)
    let set = ReviewSet(
      deviceID: nil, frame: ReviewFrame(path: "", width: 1, height: 1), subjectBoxID: nil, boxes: [], zones: [], path: path, pathAfter: after)
    ReviewPathDrawing.draw(set, in: frame, color: line, width: 4, context: context)
    let bytes = Data(bytes: try XCTUnwrap(context.data), count: side * side * 4)
    let side = side
    return { x, y in
      let at = (Int(y) * side + Int(x)) * 4
      return Pixel(red: Int(bytes[at]), green: Int(bytes[at + 1]), blue: Int(bytes[at + 2]))
    }
  }

  private let red = Pixel(red: 255, green: 0, blue: 0)
  private let white = Pixel(red: 255, green: 255, blue: 255)

  func testTheLineFollowsTheLetterboxedPictureNotTheView() throws {
    let fitted = ReviewGeometry.fitted(imageWidth: 200, imageHeight: 100, viewWidth: 100, viewHeight: 100)
    let pixel = try render([ReviewPoint(x: 0.2, y: 0), ReviewPoint(x: 0.8, y: 0)], in: fitted, ground: 1)
    XCTAssertEqual(pixel(50, 25), red, "the top of the picture is 25 points down")
    XCTAssertEqual(pixel(50, 2), white, "the letterbox stays untouched")
  }

  func testTheLineFollowsACropLikeTheBoxes() throws {
    let crop = ReviewBBox(x: 0.5, y: 0.5, w: 0.5, h: 0.5)
    let frame = ReviewGeometry.frameRect(crop: crop, in: ReviewRect(x: 0, y: 0, width: 100, height: 100))
    let pixel = try render([ReviewPoint(x: 0, y: 0.75), ReviewPoint(x: 1, y: 0.75)], in: frame, ground: 1)
    XCTAssertEqual(pixel(50, 50), red)
    XCTAssertEqual(pixel(50, 75), white)
  }

  func testTheLineReadsOnABrightAndOnADarkGround() throws {
    let whole = ReviewRect(x: 0, y: 0, width: 100, height: 100)
    let path = [ReviewPoint(x: 0.2, y: 0.5), ReviewPoint(x: 0.8, y: 0.5)]
    let bright = try render(path, in: whole, ground: 1)
    XCTAssertEqual(bright(50, 50), red)
    let edge = bright(50, 53)
    XCTAssertEqual(Double(edge.red), 121, accuracy: 3, "the edge is the casing, not the line")
    XCTAssertEqual(Double(edge.blue), 121, accuracy: 3)
    XCTAssertEqual(bright(50, 57), white)
    XCTAssertEqual(try render(path, in: whole, ground: 0)(50, 50), red)
  }

  func testOnlyTheOldestPointHasADotAndItsCasingIsNotDoubledWhereTheLineLeavesIt() throws {
    let pixel = try render(
      [ReviewPoint(x: 0.2, y: 0.5), ReviewPoint(x: 0.8, y: 0.5)], in: ReviewRect(x: 0, y: 0, width: 100, height: 100), ground: 1)
    XCTAssertEqual(pixel(20, 44), red, "wider than the line at the start")
    XCTAssertEqual(pixel(80, 44), white, "and not at the end")
    let casings = (20...40).flatMap { x in (40...60).map { pixel(Double(x), Double($0)) } }.filter { $0.red < 255 }
    XCTAssertFalse(casings.isEmpty)
    XCTAssertTrue(casings.allSatisfy { $0.red >= 118 }, "one casing under dot and line, never two on top of each other")
  }

  func testThePartAfterThePictureIsDashedAndHasNoDot() throws {
    let whole = ReviewRect(x: 0, y: 0, width: 100, height: 100)
    let after = [ReviewPoint(x: 0.1, y: 0.5), ReviewPoint(x: 0.9, y: 0.5)]
    let pixel = try render([], after: after, in: whole, ground: 1)
    let line = (12...88).map { pixel(Double($0), 50) }
    XCTAssertTrue(line.contains(red), "the line's own colour")
    XCTAssertTrue(line.contains(white), "with holes")
    XCTAssertEqual(pixel(10, 44), white, "no dot at its start")
    let solid = try render(after, in: whole, ground: 1)
    XCTAssertTrue((12...88).allSatisfy { solid(Double($0), 50) == red })
  }

  /// Neither view is compiled here: that each one draws the path, over the zones and under the zone names and the
  /// boxes, is read off its source. The watch draws no names.
  func testBothSurfacesDrawThePathAboveTheZonesAndBelowTheBoxes() throws {
    let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    for (file, body, steps) in [
      ("ContentExtension/ReviewCanvasView.swift", "func draw(_ rect: CGRect)", ["drawZone(zone", "drawPath(state", "drawZoneNames(state", "drawBox(box", "state.review, in: area"]),
      ("Watch/WatchReviewView.swift", "struct ReviewCropView", ["in review.zones", "ReviewPathDrawing.draw(", "review, in: frame", "in review.boxes", "of: box.bbox, in: frame"]),
    ] {
      let source = try String(contentsOf: root.appendingPathComponent(file), encoding: .utf8)
      var rest = source[try XCTUnwrap(source.range(of: body), file).upperBound...]
      for step in steps { rest = rest[try XCTUnwrap(rest.range(of: step), "\(file): \(step) in its place").upperBound...] }
    }
  }

  func testNoPathDrawsNothing() throws {
    for path in [[], [ReviewPoint(x: 0.5, y: 0.5)]] {
      let pixel = try render(path, in: ReviewRect(x: 0, y: 0, width: 100, height: 100), ground: 1)
      XCTAssertTrue((0..<100).allSatisfy { at in (0..<100).allSatisfy { pixel(Double(at), Double($0)) == white } })
    }
  }
}
