import XCTest

@testable import PushKitCore

enum ReviewFixtures {
  static let ref = "dlv_AbCdEfGhIjKlMnOpQrStUv"
  static let path = "review/\(ref)"

  static func box(
    _ id: String, _ cls: String = "person", x: Double = 0.1, y: Double = 0.1, w: Double = 0.2, h: Double = 0.3,
    answers: [ReviewAnswerOption]? = nil, answered: ReviewAnswered? = nil
  ) -> ReviewBox {
    ReviewBox(
      id: id, className: cls, score: 0.87, bbox: ReviewBBox(x: x, y: y, w: w, h: h),
      answers: answers ?? [
        ReviewAnswerOption(id: "correct", text: "Correct"), ReviewAnswerOption(id: "wrong", text: "Nothing there"),
        ReviewAnswerOption(id: "wrong-as:vehicle", text: "It is a vehicle", more: true),
      ], answered: answered)
  }

  static func set(_ boxes: [ReviewBox], subject: String? = nil) -> ReviewSet {
    ReviewSet(
      deviceID: 101, frame: ReviewFrame(path: "\(path)/frame", width: 2560, height: 1440), subjectBoxID: subject, boxes: boxes,
      zones: [])
  }

  static let body = #"""
    {"v":1,"deviceId":101,"at":1766480000000,"future":{"x":1},
     "frame":{"path":"review/dlv_AbCdEfGhIjKlMnOpQrStUv/frame","width":2560,"height":1440},
     "subjectBoxId":"b1",
     "boxes":[
      {"id":"b1","class":"person","label":null,"score":0.87,"bbox":{"x":0.41,"y":0.22,"w":0.10,"h":0.35},
       "answers":[{"id":"correct","text":"Correct"},{"id":"wrong-as:vehicle","text":"It is a vehicle","more":true},{"nope":1}],
       "answered":null,"extra":true},
      {"id":"b2","class":"animal","bbox":{"x":0.7,"y":0.5,"w":0.1,"h":0.1},"answers":[],
       "answered":{"answerId":"wrong","at":1766480060000,"text":"Nothing there"}},
      {"id":"bad","class":"x","bbox":{"x":"left"}},
      "junk"],
     "zones":[{"id":"z1","name":"Driveway","points":[[0.1,0.5],[0.6,0.5],[0.6,1]]},
              {"id":"z2","name":"Bad","points":[[0.1,0.5],[0.6]]},
              {"id":"z3","name":"Two","points":[[0.1,0.5],[0.6,0.5]]}]}
    """#
}

final class ReviewSetTests: XCTestCase {
  private func decode(_ json: String, reference: String = ReviewFixtures.path) -> ReviewSet? {
    ReviewSetDecoder.decode(Data(json.utf8), reference: reference)
  }

  func testTheContractExampleDecodesAndEachBadPartIsDroppedAlone() throws {
    let set = try XCTUnwrap(decode(ReviewFixtures.body))
    XCTAssertEqual(set.deviceID, 101)
    XCTAssertEqual(set.frame, ReviewFrame(path: "review/\(ReviewFixtures.ref)/frame", width: 2560, height: 1440))
    XCTAssertEqual(set.subjectBoxID, "b1")
    XCTAssertEqual(set.boxes.map(\.id), ["b1", "b2"], "the box with no readable bbox and the non-object are dropped")
    XCTAssertEqual(set.box(id: "b1")?.answers.map(\.id), ["correct", "wrong-as:vehicle"])
    XCTAssertEqual(set.box(id: "b1")?.answers.map(\.more), [false, true])
    XCTAssertNil(set.box(id: "b1")?.label)
    XCTAssertEqual(set.box(id: "b2")?.answered, ReviewAnswered(answerID: "wrong", text: "Nothing there"))
    XCTAssertEqual(set.zones.map(\.id), ["z1"], "a zone with a bad point or under three points is dropped")
    XCTAssertEqual(set.zones.first?.name, "Driveway")
  }

  func testOnlyVersionOneIsUsable() {
    XCTAssertNil(decode(ReviewFixtures.body.replacingOccurrences(of: #""v":1"#, with: #""v":2"#)))
    XCTAssertNil(decode(ReviewFixtures.body.replacingOccurrences(of: #""v":1,"#, with: "")))
    XCTAssertNil(decode(ReviewFixtures.body.replacingOccurrences(of: #""v":1"#, with: #""v":true"#)))
    XCTAssertNil(decode("[1]"))
    XCTAssertNil(decode("not json"))
  }

  func testAFrameThatIsNotThisDeliverysOrHasNoSizeMakesTheSetUnavailable() {
    XCTAssertNil(decode(ReviewFixtures.body, reference: "review/dlv_ZZZZZZZZZZZZZZZZZZZZZZ"))
    XCTAssertNil(decode(ReviewFixtures.body.replacingOccurrences(of: #""width":2560"#, with: #""width":0"#)))
    XCTAssertNil(decode(ReviewFixtures.body.replacingOccurrences(of: "/frame", with: "/other")))
  }

  func testCoordinatesOutsideTheFrameAreClampedAndAFlatBoxIsDropped() throws {
    let json = #"""
      {"v":1,"frame":{"path":"review/dlv_AbCdEfGhIjKlMnOpQrStUv/frame","width":10,"height":10},"boxes":[
       {"id":"a","class":"c","bbox":{"x":-0.2,"y":0.75,"w":0.5,"h":0.5},"answers":[{"id":"x","text":"X"}]},
       {"id":"b","class":"c","bbox":{"x":1.4,"y":0.1,"w":0.2,"h":0.2},"answers":[{"id":"x","text":"X"}]}],
       "zones":[{"id":"z","points":[[-1,0.5],[2,0.5],[0.5,3]]}]}
      """#
    let set = try XCTUnwrap(decode(json))
    XCTAssertEqual(set.boxes.map(\.id), ["a"])
    XCTAssertEqual(set.boxes.first?.bbox, ReviewBBox(x: 0, y: 0.75, w: 0.5, h: 0.25))
    XCTAssertEqual(set.zones.first?.points, [ReviewPoint(x: 0, y: 0.5), ReviewPoint(x: 1, y: 0.5), ReviewPoint(x: 0.5, y: 1)])
    XCTAssertNil(set.zones.first?.name)
  }

  func testASubjectThatNamesNoBoxIsNoSubjectAndDuplicatesKeepTheFirst() throws {
    let json = ReviewFixtures.body.replacingOccurrences(of: #""subjectBoxId":"b1""#, with: #""subjectBoxId":"gone""#)
    XCTAssertNil(try XCTUnwrap(decode(json)).subjectBoxID)
    let dup = #"""
      {"v":1,"frame":{"path":"review/dlv_AbCdEfGhIjKlMnOpQrStUv/frame","width":1,"height":1},"subjectBoxId":null,"boxes":[
       {"id":"a","class":"first","bbox":{"x":0,"y":0,"w":0.1,"h":0.1},"answers":[{"id":"x","text":"X"}]},{"id":"a","class":"second","bbox":{"x":0,"y":0,"w":0.1,"h":0.1},"answers":[{"id":"x","text":"X"}]}]}
      """#
    XCTAssertEqual(try XCTUnwrap(decode(dup)).boxes.map(\.className), ["first"])
  }

  func testAnEmptySetIsStillASetWithNoBoxes() throws {
    let json = #"{"v":1,"frame":{"path":"review/dlv_AbCdEfGhIjKlMnOpQrStUv/frame","width":1,"height":1},"subjectBoxId":null,"boxes":[]}"#
    XCTAssertEqual(try XCTUnwrap(decode(json)).boxes, [])
  }
}

final class ReviewGeometryTests: XCTestCase {
  func testAFrameWiderThanTheViewIsLetterboxedTopAndBottom() {
    let fitted = ReviewGeometry.fitted(imageWidth: 2000, imageHeight: 1000, viewWidth: 400, viewHeight: 400)
    XCTAssertEqual(fitted, ReviewRect(x: 0, y: 100, width: 400, height: 200))
  }

  func testATallFrameIsPillarboxedLeftAndRight() {
    let fitted = ReviewGeometry.fitted(imageWidth: 1000, imageHeight: 2000, viewWidth: 400, viewHeight: 400)
    XCTAssertEqual(fitted, ReviewRect(x: 100, y: 0, width: 200, height: 400))
  }

  func testFractionsMapThroughTheFittedRectNotTheView() {
    let fitted = ReviewRect(x: 0, y: 100, width: 400, height: 200)
    XCTAssertEqual(
      ReviewGeometry.viewRect(of: ReviewBBox(x: 0.5, y: 0.25, w: 0.25, h: 0.5), in: fitted),
      ReviewRect(x: 200, y: 150, width: 100, height: 100))
    XCTAssertEqual(ReviewGeometry.viewPoint(of: ReviewPoint(x: 1, y: 1), in: fitted), ReviewPoint(x: 400, y: 300))
    XCTAssertEqual(ReviewGeometry.fraction(of: ReviewPoint(x: 200, y: 200), in: fitted), ReviewPoint(x: 0.5, y: 0.5))
    XCTAssertNil(ReviewGeometry.fraction(of: ReviewPoint(x: 200, y: 50), in: fitted), "the letterbox is not the picture")
  }

  func testDegenerateSizesGiveTheEmptyRect() {
    XCTAssertEqual(ReviewGeometry.fitted(imageWidth: 0, imageHeight: 10, viewWidth: 10, viewHeight: 10).width, 0)
    XCTAssertEqual(ReviewGeometry.fitted(imageWidth: 10, imageHeight: 10, viewWidth: 0, viewHeight: 10).height, 0)
  }

  func testTheSmallestBoxUnderTheFingerWins() {
    let fitted = ReviewRect(x: 0, y: 0, width: 1000, height: 1000)
    let big = ReviewFixtures.box("big", x: 0.1, y: 0.1, w: 0.6, h: 0.6)
    let small = ReviewFixtures.box("small", x: 0.3, y: 0.3, w: 0.1, h: 0.1)
    XCTAssertEqual(ReviewGeometry.hit(ReviewPoint(x: 350, y: 350), boxes: [big, small], in: fitted), "small")
    XCTAssertEqual(ReviewGeometry.hit(ReviewPoint(x: 350, y: 350), boxes: [small, big], in: fitted), "small", "order does not decide")
    XCTAssertEqual(ReviewGeometry.hit(ReviewPoint(x: 600, y: 600), boxes: [big, small], in: fitted), "big")
    XCTAssertNil(ReviewGeometry.hit(ReviewPoint(x: 900, y: 900), boxes: [big, small], in: fitted))
  }

  func testAThinBoxIsReachableWithinTheTouchSlopOnly() {
    let fitted = ReviewRect(x: 0, y: 0, width: 1000, height: 1000)
    let box = ReviewFixtures.box("a", x: 0.5, y: 0.5, w: 0.1, h: 0.1)
    XCTAssertEqual(ReviewGeometry.hit(ReviewPoint(x: 495, y: 550), boxes: [box], in: fitted), "a")
    XCTAssertNil(ReviewGeometry.hit(ReviewPoint(x: 480, y: 550), boxes: [box], in: fitted))
  }
}
