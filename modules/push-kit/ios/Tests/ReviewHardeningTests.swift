import XCTest

@testable import PushKitCore

final class ReviewHardeningTests: XCTestCase {
  private static let bbox = #""bbox":{"x":0,"y":0,"w":0.1,"h":0.1}"#

  private func decode(boxes: String) -> ReviewSet? {
    let json = #"{"v":1,"frame":{"path":"review/dlv_AbCdEfGhIjKlMnOpQrStUv/frame","width":1,"height":1},"boxes":["# + boxes + "]}"
    return ReviewSetDecoder.decode(Data(json.utf8), reference: ReviewFixtures.path)
  }

  func testABoxWithNoUsableAnswerAndNoAnswerYetIsDroppedAndAnAnsweredOneStays() throws {
    let bbox = Self.bbox
    let set = try XCTUnwrap(
      decode(
        boxes: """
          {"id":"empty","class":"c",\(bbox),"answers":[]},
          {"id":"junk","class":"c",\(bbox),"answers":[{"nope":1},{"id":"a"}]},
          {"id":"none","class":"c",\(bbox)},
          {"id":"done","class":"c",\(bbox),"answers":[],"answered":{"answerId":"wrong-label","text":"Wrong label"}},
          {"id":"ok","class":"c",\(bbox),"answers":[{"id":"correct","text":"Correct"}]}
          """))
    XCTAssertEqual(set.boxes.map(\.id), ["done", "ok"])
    XCTAssertEqual(set.box(id: "done")?.answered?.text, "Wrong label")
    let none = try XCTUnwrap(decode(boxes: #"{"id":"e","class":"c",\#(bbox),"answers":[]}"#))
    XCTAssertEqual(none.boxes, [], "no usable box: the coordinator treats the set as unavailable")
  }

  func testAnIdTooLongToPostIsDroppedNeverTruncated() throws {
    let long = String(repeating: "a", count: ReviewSetDecoder.maxIDLength + 1)
    let fits = String(repeating: "b", count: ReviewSetDecoder.maxIDLength)
    let bbox = Self.bbox
    let set = try XCTUnwrap(
      decode(
        boxes: """
          {"id":"\(long)","class":"c",\(bbox),"answers":[{"id":"correct","text":"Correct"}]},
          {"id":"\(fits)","class":"c",\(bbox),"answers":[{"id":"\(long)","text":"Too long"},{"id":"correct","text":"Correct"}]}
          """))
    XCTAssertEqual(set.boxes.map(\.id), [fits])
    XCTAssertEqual(set.boxes.first?.answers.map(\.id), ["correct"])
  }

  func testTheFrameTakesThePicturesOwnAspect() {
    let declared = ReviewFrame(path: "review/x/frame", width: 2560, height: 1440)
    XCTAssertFalse(declared.reconciled(imageWidth: 1280, imageHeight: 720).disagrees, "same aspect, smaller picture")
    let drawn = declared.reconciled(imageWidth: 1280, imageHeight: 960)
    XCTAssertTrue(drawn.disagrees)
    XCTAssertEqual(drawn.frame, ReviewFrame(path: "review/x/frame", width: 1280, height: 960))
    XCTAssertEqual(declared.reconciled(imageWidth: 0, imageHeight: 0).frame, declared)
  }

  func testHidingEveryVerdictLeavesAnEmptyBarNotTheCategorysOwnButtons() {
    let verdicts = [
      ButtonRecord(identifier: "pk.0", action: ActionModel(type: .rule, value: nil, title: "Correct", ruleCode: "c", verdict: true)),
      ButtonRecord(identifier: "pk.1", action: ActionModel(type: .rule, value: nil, title: "Wrong", ruleCode: "w", verdict: true)),
    ]
    XCTAssertEqual(ActionCategoryBuilder.actionsToShow(for: verdicts, hidingVerdicts: true)?.count, 0)
    XCTAssertEqual(ActionCategoryBuilder.actionsToShow(for: verdicts, hidingVerdicts: false)?.count, 2)
    XCTAssertNil(ActionCategoryBuilder.actionsToShow(for: [], hidingVerdicts: true), "nothing stored: the category's own buttons stay")
  }

  func testAnAnswerForAPreviousNotificationIsStale() {
    var gate = StaleGuard()
    let token = gate.current
    XCTAssertTrue(gate.isCurrent(token))
    gate.advance()
    XCTAssertFalse(gate.isCurrent(token), "the coordinator drops a load or a send that finishes after a reset")
  }
}
