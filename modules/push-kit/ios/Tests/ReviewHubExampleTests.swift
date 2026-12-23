import XCTest

@testable import PushKitCore

/// The hub handler's own output for one delivery (a GET, a POST of four answers, the GET after): the two halves of the
/// review contract read the same bytes (planning#1499).
final class ReviewHubExampleTests: XCTestCase {
  private let reference = "review/dlv_n4kTEIxP0-AyxBEGlZ3ADQ"
  private let before = #"""
    {"v":1,"deviceId":12,"at":1799999995000,"frame":{"path":"review/dlv_n4kTEIxP0-AyxBEGlZ3ADQ/frame","width":2560,"height":1440},"subjectBoxId":"b1","boxes":[{"id":"b1","class":"person","label":null,"score":0.87,"bbox":{"x":0.41,"y":0.22,"w":0.1,"h":0.35},"answers":[{"id":"correct","text":"Correct","more":false},{"id":"wrong","text":"Wrong","more":false},{"id":"wrong-as:vehicle","text":"It is: Vehicle","more":false},{"id":"wrong-as:animal","text":"It is: Animal","more":false},{"id":"wrong-as:package","text":"It is: Package","more":true},{"id":"box-off","text":"Box imprecise","more":true}],"answered":null},{"id":"b2","class":"dog","label":null,"score":null,"bbox":{"x":0.1,"y":0.6,"w":0.1,"h":0.1},"answers":[{"id":"correct","text":"Correct","more":false},{"id":"wrong","text":"Wrong","more":false},{"id":"wrong-as:person","text":"It is: Person","more":false},{"id":"wrong-as:vehicle","text":"It is: Vehicle","more":false},{"id":"wrong-as:package","text":"It is: Package","more":true},{"id":"box-off","text":"Box imprecise","more":true}],"answered":null}],"zones":[{"id":"z1","name":"Driveway","points":[[0.1,0.5],[0.6,0.5],[0.6,1]]}]}
    """#
  private let posted = #"""
    {"results":[{"boxId":"b1","status":"saved","text":"Correct","answered":{"answerId":"correct","at":1800000000000,"text":"Correct"}},{"boxId":"b2","status":"refused","reason":"budget-full","text":"This camera already holds as many tracks for retraining as it may — nothing was changed"},{"boxId":"b9","status":"refused","reason":"unknownBox","text":"That box is not part of this review — nothing was changed"},{"boxId":"b1","status":"already","text":"Correct","answered":{"answerId":"correct","at":1800000000000,"text":"Correct"}}]}
    """#
  private let after = #"""
    {"v":1,"deviceId":12,"at":1799999995000,"frame":{"path":"review/dlv_n4kTEIxP0-AyxBEGlZ3ADQ/frame","width":2560,"height":1440},"subjectBoxId":"b1","boxes":[{"id":"b1","class":"person","label":null,"score":0.87,"bbox":{"x":0.41,"y":0.22,"w":0.1,"h":0.35},"answers":[{"id":"correct","text":"Correct","more":false},{"id":"wrong","text":"Wrong","more":false},{"id":"wrong-as:vehicle","text":"It is: Vehicle","more":false},{"id":"wrong-as:animal","text":"It is: Animal","more":false},{"id":"wrong-as:package","text":"It is: Package","more":true},{"id":"box-off","text":"Box imprecise","more":true}],"answered":{"answerId":"correct","at":1800000000000,"text":"Correct"}},{"id":"b2","class":"dog","label":null,"score":null,"bbox":{"x":0.1,"y":0.6,"w":0.1,"h":0.1},"answers":[{"id":"correct","text":"Correct","more":false},{"id":"wrong","text":"Wrong","more":false},{"id":"wrong-as:person","text":"It is: Person","more":false},{"id":"wrong-as:vehicle","text":"It is: Vehicle","more":false},{"id":"wrong-as:package","text":"It is: Package","more":true},{"id":"box-off","text":"Box imprecise","more":true}],"answered":null}],"zones":[{"id":"z1","name":"Driveway","points":[[0.1,0.5],[0.6,0.5],[0.6,1]]}]}
    """#

  func testTheHubsReviewDecodesWithNothingDropped() throws {
    let set = try XCTUnwrap(ReviewSetDecoder.decode(Data(before.utf8), reference: reference))
    XCTAssertEqual(set.deviceID, 12)
    XCTAssertEqual(set.subject?.id, "b1")
    XCTAssertEqual(set.boxes.map(\.id), ["b1", "b2"])
    XCTAssertEqual(set.boxes.map(\.answers.count), [6, 6])
    XCTAssertEqual(set.boxes[0].answers.filter(\.more).map(\.id), ["wrong-as:package", "box-off"])
    XCTAssertEqual(set.boxes.map(\.answered), [nil, nil])
    XCTAssertNil(set.boxes[1].score)
    XCTAssertEqual(set.zones.map(\.points.count), [3])
  }

  func testTheHubsResultsKeepTheirOrderAndEveryRefusalKeepsItsText() throws {
    let results = try XCTUnwrap(ReviewClient.parseResults(Data(posted.utf8)))
    XCTAssertEqual(results.map(\.boxID), ["b1", "b2", "b9", "b1"])
    XCTAssertEqual(results.first?.result, .saved)
    XCTAssertEqual(results.last?.result, .already(ReviewAnswered(answerID: "correct", text: "Correct")))
    for entry in results[1...2] {
      guard case .refused(let text) = entry.result else { return XCTFail("\(entry.boxID) is not a refusal") }
      XCTAssertTrue(text?.hasSuffix("nothing was changed") == true)
    }
  }

  func testTheAnswerIsOnItsBoxInTheReviewReadAfterwards() throws {
    let set = try XCTUnwrap(ReviewSetDecoder.decode(Data(after.utf8), reference: reference))
    XCTAssertEqual(set.box(id: "b1")?.answered, ReviewAnswered(answerID: "correct", text: "Correct"))
    XCTAssertNil(set.box(id: "b2")?.answered)
  }

  /// An "It is: X" answer comes back under another id than the one sent, so only the hub's words name it.
  func testAnAnswerIDTheBoxDoesNotListIsStillReadWithTheHubsWords() throws {
    let relabelled = after.replacingOccurrences(
      of: #""answered":{"answerId":"correct","at":1800000000000,"text":"Correct"}"#,
      with: #""answered":{"answerId":"wrong-label","at":1800000000000,"text":"It is: Vehicle"}"#)
    XCTAssertNotEqual(relabelled, after)
    let box = try XCTUnwrap(ReviewSetDecoder.decode(Data(relabelled.utf8), reference: reference)?.box(id: "b1"))
    XCTAssertNil(box.text(ofAnswer: "wrong-label"))
    XCTAssertEqual(box.answered, ReviewAnswered(answerID: "wrong-label", text: "It is: Vehicle"))
  }
}
