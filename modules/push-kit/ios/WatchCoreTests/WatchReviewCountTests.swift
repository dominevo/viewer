import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The count question on the watch (planning#1650): first the count, then the objects as in every review.
final class WatchReviewCountTests: XCTestCase {
  private let reference = "review/dlv_AbCdEfGhIjKlMnOpQrStUv"
  private let italian = ["it"]

  private func count(_ counted: Int = 2, answered: ReviewCountAnswered? = nil) -> ReviewCount {
    let ids = ["0", "1", "2", "3", "4", "5", "6+"]
    return ReviewCount(
      counted: counted, question: "Counted \(counted) vehicles. Is it right?",
      choices: ids.map { ReviewCount.Choice(id: $0, text: $0, isCounted: $0 == (counted >= 6 ? "6+" : String(counted))) }, answered: answered)
  }

  private func box(_ id: String, answered: Bool = false) -> ReviewBox {
    ReviewBox(
      id: id, className: "vehicle", score: 0.87, bbox: ReviewBBox(x: 0.1, y: 0.1, w: 0.2, h: 0.3),
      answers: [ReviewAnswerOption(id: "correct", text: "Correct"), ReviewAnswerOption(id: "wrong", text: "Nothing there")],
      answered: answered ? ReviewAnswered(answerID: "correct", text: "Correct") : nil)
  }

  private func opened(_ count: ReviewCount, boxes: [String] = ["b1", "b2"], settled: Set<String> = [], frame: Bool = true) -> WatchReview {
    WatchReview().ready(
      ReviewSet(
        deviceID: 7, frame: frame ? ReviewFrame(path: "\(reference)/frame", width: 1600, height: 900) : nil, subjectBoxID: boxes.first,
        boxes: boxes.map { box($0, answered: settled.contains($0)) }, zones: [], count: count))
  }

  private func reply(_ count: String) -> WatchReview.Reply { .response(status: 200, body: Data(#"{"results":[],"count":\#(count)}"#.utf8)) }
  private let saved =
    #"{"status":"saved","text":"Reported: there were 3","answered":{"right":false,"actual":"3","text":"Reported: there were 3","note":"Long note"}}"#

  func testTheCountIsAskedBeforeTheObjectsAndNeedsThePicture() {
    let review = opened(count())
    XCTAssertEqual(review.screen, .count)
    XCTAssertEqual(review.missing, .picture)
    XCTAssertNil(review.confirmingCount(), "the answer is about what is in the picture")
    XCTAssertNotNil(review.pictureShown().confirmingCount())
  }

  func testAFreedZoneIsAskedWithoutAPicture() throws {
    let review = opened(count(0), boxes: [], frame: false)
    XCTAssertEqual(review.screen, .count)
    XCTAssertNil(review.missing)
    XCTAssertEqual(try XCTUnwrap(review.confirmingCount()).count, .right)
  }

  func testRightSendsAtOnceAndTheObjectsComeAfterwards() throws {
    let sent = try XCTUnwrap(opened(count()).pictureShown().confirmingCount())
    XCTAssertEqual(sent.count, .right)
    XCTAssertEqual(sent.answers, [])
    XCTAssertTrue(sent.review.isSending)
    XCTAssertNil(sent.review.confirmingCount())
    let done = sent.review.finishing(reply(saved))
    XCTAssertEqual(done.screen, .counted(saved: true))
    XCTAssertTrue(done.tookAnswer)
    XCTAssertFalse(done.isComplete, "what the hub said is read before anything closes")
    XCTAssertEqual(done.goingOn(), done)
    let objects = done.next()
    XCTAssertEqual(objects.screen, .question)
    XCTAssertEqual(objects.box?.id, "b1")
    XCTAssertEqual(objects.position?.count, 2)
  }

  func testWrongAsksTheNumberFromTheCountedOneWhichCannotBeSent() throws {
    let asked = opened(count()).pictureShown().disputingCount()
    XCTAssertEqual(asked.screen, .number)
    XCTAssertEqual(asked.numberIndex, 2)
    XCTAssertEqual(asked.numberText, "2")
    XCTAssertFalse(asked.canReport)
    XCTAssertNil(asked.reportingCount())
    let three = asked.turning(to: 3)
    XCTAssertEqual(three.numberText, "3")
    XCTAssertTrue(three.canReport)
    XCTAssertEqual(try XCTUnwrap(three.reportingCount()).count, .wrong(actual: "3"))
    XCTAssertFalse(three.turning(to: 2).canReport, "back on the counted number nothing can be sent")
    XCTAssertEqual(three.turning(to: 40).numberText, "6+")
    XCTAssertEqual(three.turning(to: -4).numberText, "0")
    XCTAssertEqual(three.leavingNumber().screen, .count)
  }

  func testSixOrMoreStartAtTheLastChoice() {
    let asked = opened(count(8)).pictureShown().disputingCount()
    XCTAssertEqual(asked.numberText, "6+")
    XCTAssertFalse(asked.canReport)
    XCTAssertTrue(asked.turning(to: 5).canReport)
  }

  func testASendThatDidNotArriveKeepsTheNumberAndIsRepeated() throws {
    let sent = try XCTUnwrap(opened(count()).pictureShown().disputingCount().turning(to: 3).reportingCount())
    XCTAssertEqual(sent.review.turning(to: 5), sent.review, "the number on its way stays")
    let failed = sent.review.finishing(.unreachable)
    XCTAssertEqual(failed.screen, .number)
    XCTAssertEqual(failed.numberText, "3")
    XCTAssertEqual(failed.trouble, .unreachable)
    XCTAssertEqual(try XCTUnwrap(failed.resending()).count, .wrong(actual: "3"))
    XCTAssertNil(failed.turning(to: 4).trouble)
    let right = try XCTUnwrap(opened(count()).pictureShown().confirmingCount()).review.finishing(.unreachable)
    XCTAssertEqual(right.screen, .count)
    XCTAssertEqual(try XCTUnwrap(right.resending()).count, .right)
  }

  func testARefusalKeepsTheHubsWordsAndMayBeRepeated() throws {
    let sent = try XCTUnwrap(opened(count()).pictureShown().confirmingCount())
    let refused = sent.review.finishing(reply(#"{"status":"refused","reason":"frame","text":"Try again"}"#))
    XCTAssertEqual(refused.trouble, .refused("Try again"))
    XCTAssertNotNil(refused.resending())
    let closed = sent.review.finishing(reply(#"{"status":"refused","reason":"expired","text":"Gone"}"#))
    XCTAssertEqual(closed.screen, .problem(.expired))
    let none = #"{"status":"refused","reason":"no-count","text":"Nothing to ask"}"#
    XCTAssertEqual(sent.review.finishing(reply(none)).screen, .question, "the objects are left")
    let freed = try XCTUnwrap(opened(count(0), boxes: [], frame: false).confirmingCount())
    XCTAssertEqual(freed.review.finishing(reply(none)).screen, .problem(.nothing))
  }

  func testAnAnswerGivenBeforeGoesOnToTheObjectsAndIsShownWhenThereAreNone() {
    let answered = ReviewCountAnswered(right: false, text: "Reported: there were 3")
    XCTAssertEqual(opened(count(answered: answered)).screen, .question)
    XCTAssertEqual(opened(count(answered: answered)).box?.id, "b1")
    XCTAssertEqual(opened(count(0, answered: answered), boxes: [], frame: false).screen, .counted(saved: true))
  }

  /// Everything was answered on another device: there is no object to open, so what stands is shown.
  func testAReviewWithNothingLeftShowsTheCountThatStands() {
    let answered = ReviewCountAnswered(right: false, text: "Reported: there were 3")
    let all = opened(count(answered: answered), settled: ["b1", "b2"]).pictureShown()
    XCTAssertEqual(all.screen, .counted(saved: true))
    XCTAssertNil(all.nextBox)
    XCTAssertEqual(WatchReviewText.countDone(all, preferredLanguages: italian).title, "Reported: there were 3")
    let one = opened(count(answered: answered), settled: ["b1"])
    XCTAssertEqual(one.screen, .question)
    XCTAssertEqual(one.box?.id, "b2")
  }

  /// The crown keeps turning under the finger while a send runs: its own value goes back to the number on its way.
  func testTheCrownStaysOnTheNumberWhileASendRuns() throws {
    let asked = opened(count()).pictureShown().disputingCount().turning(to: 3)
    XCTAssertEqual(asked.crown(at: 3.4), 3.4, "between two detents it moves freely")
    XCTAssertEqual(asked.crown(at: 5), 5)
    let sent = try XCTUnwrap(asked.reportingCount()).review
    XCTAssertEqual(sent.crown(at: 5), 3)
    let failed = sent.finishing(.unreachable)
    XCTAssertEqual(failed.turning(to: Int(failed.crown(at: sent.crown(at: 5) + 1))).numberText, "4", "the next detent is the next number")
  }

  func testTheWordsAreShortAndNoneSaysTheZoneChanges() throws {
    XCTAssertEqual(WatchReviewText.countQuestion(2, preferredLanguages: italian), "Contati 2. È giusto?")
    XCTAssertEqual(WatchReviewText.countQuestion(1, preferredLanguages: italian), "Contato 1. È giusto?")
    XCTAssertEqual(WatchReviewText.countedNumber(2, preferredLanguages: italian), "contati 2")
    let reported = try XCTUnwrap(opened(count()).pictureShown().disputingCount().turning(to: 3).reportingCount()).review.finishing(reply(saved))
    XCTAssertEqual(WatchReviewText.countDone(reported, preferredLanguages: italian).title, "Reported: there were 3")
    XCTAssertEqual(WatchReviewText.countDone(reported, preferredLanguages: italian).line, "Lo stato della zona non cambia")
  }
}
