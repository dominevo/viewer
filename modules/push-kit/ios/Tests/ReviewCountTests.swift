import XCTest

@testable import PushKitCore

/// The bodies of the hub's contract for the count question (planning#1650), shared with the watch's specs in their own words.
enum ReviewCountFixtures {
  static let path = ReviewFixtures.path

  static func choices(counted: String) -> String {
    ["0", "1", "2", "3", "4", "5", "6+"].map { #"{"id":"\#($0)","text":"\#($0)"\#($0 == counted ? #","counted":true"# : "")}"# }
      .joined(separator: ",")
  }

  private static func box(_ id: String, _ score: Double, _ x: Double) -> String {
    #"""
    {"id":"\#(id)","class":"vehicle","label":null,"score":\#(score),"bbox":{"x":\#(x),"y":0.4,"w":0.2,"h":0.2},
     "answers":[{"id":"correct","text":"Correct"},{"id":"wrong","text":"Nothing there"}],
     "labels":[{"id":"correct","class":"vehicle","text":"Vehicle","current":true},{"id":"wrong","class":"none","text":"Nothing there"},
               {"id":"wrong-as:person","class":"person","text":"Person"}],"answered":null}
    """#
  }

  /// Two counted objects and a third one outside the zone.
  static func changed(boxIDs: String? = #"["b1","b2"]"#, answered: String = "null") -> String {
    #"""
    {"v":1,"deviceId":7,"at":1792593648000,"frame":{"path":"\#(path)/frame","width":2560,"height":1440},"subjectBoxId":"b1",
     "boxes":[\#(box("b1", 0.87, 0.1)),\#(box("b2", 0.71, 0.5)),\#(box("b3", 0.6, 0.75))],
     "zones":[{"id":"z1","name":"Driveway","points":[[0,0],[1,0],[1,1]]}],
     "count":{"counted":2,"class":"vehicle","zone":{"id":"z1","name":"Driveway"},"noun":"vehicles","question":"Counted 2 vehicles. Is it right?",
      \#(boxIDs.map { #""boxIds":\#($0),"# } ?? "")"choices":[\#(choices(counted: "2"))],"answered":\#(answered)}}
    """#
  }

  static let freed = #"""
    {"v":1,"deviceId":7,"at":1792593648000,"frame":null,"noFrame":"no-source-frame","subjectBoxId":null,"boxes":[],"zones":[],
     "count":{"counted":0,"class":"vehicle","zone":{"id":"z1","name":"Driveway"},"noun":"vehicles","question":"Counted 0 vehicles. Is it right?",
      "boxIds":[],"choices":[\#(choices(counted: "0"))],"answered":null}}
    """#

  static let reported = #"{"right":false,"actual":"3","at":1792593700000,"text":"Reported: there were 3","note":"The picture goes to the Library."}"#
  static let saved = #"{"results":[],"count":{"status":"saved","text":"Reported: there were 3","answered":\#(reported)}}"#

  static func state(_ body: String = changed()) throws -> ReviewState {
    ReviewState(review: try XCTUnwrap(ReviewSetDecoder.decode(Data(body.utf8), reference: path)))
  }

  static func outcome(_ body: String) -> ReviewSendOutcome { ReviewClient.outcome(from: .success(Data(body.utf8))) }
}

final class ReviewCountTests: XCTestCase {
  private typealias Fix = ReviewCountFixtures
  private let italian = ["it"]
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "T")

  private func decode(_ body: String) -> ReviewSet? { ReviewSetDecoder.decode(Data(body.utf8), reference: Fix.path) }

  // MARK: reading

  func testTheQuestionIsReadAndOnlyTheCountedObjectsAreKept() throws {
    let set = try XCTUnwrap(decode(Fix.changed()))
    let count = try XCTUnwrap(set.count)
    XCTAssertEqual(count.counted, 2)
    XCTAssertEqual(count.question, "Counted 2 vehicles. Is it right?")
    XCTAssertEqual(count.choices.map(\.id), ["0", "1", "2", "3", "4", "5", "6+"])
    XCTAssertEqual(count.choices.filter(\.isCounted).map(\.id), ["2"])
    XCTAssertNil(count.answered)
    XCTAssertEqual(set.boxes.map(\.id), ["b1", "b2"])
  }

  func testWithoutTheListEveryObjectIsShownAndAnEmptyListMeansNone() throws {
    XCTAssertEqual(decode(Fix.changed(boxIDs: nil))?.boxes.map(\.id), ["b1", "b2", "b3"], "not known is never none")
    let none = try XCTUnwrap(decode(Fix.changed(boxIDs: "[]")))
    XCTAssertEqual(none.boxes, [])
    XCTAssertNil(none.subject)
  }

  func testAFreedZoneHasAQuestionAndNoFrame() throws {
    let set = try XCTUnwrap(decode(Fix.freed))
    XCTAssertNil(set.frame)
    XCTAssertEqual(set.count?.counted, 0)
    XCTAssertEqual(set.boxes, [])
  }

  func testNoFrameIsUsableOnlyWithAQuestion() {
    let plain = ReviewFixtures.body.replacingOccurrences(
      of: #""frame":{"path":"review/dlv_AbCdEfGhIjKlMnOpQrStUv/frame","width":2560,"height":1440}"#, with: #""frame":null"#)
    XCTAssertNotEqual(plain, ReviewFixtures.body)
    XCTAssertNil(decode(plain))
    XCTAssertNil(decode(Fix.changed().replacingOccurrences(of: "\(Fix.path)/frame", with: "review/other/frame")), "a bad frame is not a missing one")
    XCTAssertNil(decode(ReviewFixtures.body)?.count)
  }

  func testACountThatCannotBeAskedIsNoCount() {
    XCTAssertNil(decode(Fix.changed().replacingOccurrences(of: #""question":"Counted 2 vehicles. Is it right?","#, with: ""))?.count)
    XCTAssertNil(decode(Fix.changed().replacingOccurrences(of: Fix.choices(counted: "2"), with: ""))?.count)
  }

  // MARK: sending

  func testTheBodyCarriesTheCountAloneOrBesideTheAnswers() throws {
    func body(_ answers: [ReviewAnswerChoice], _ count: ReviewCountAnswer?) -> String? {
      ReviewClient.submitRequest(path: Fix.path, answers: answers, count: count, credentials: credentials)?.httpBody
        .flatMap { String(data: $0, encoding: .utf8) }
    }
    XCTAssertEqual(body([], .right), #"{"count":{"right":true}}"#)
    XCTAssertEqual(body([], .wrong(actual: "3")), #"{"count":{"actual":"3","right":false}}"#)
    XCTAssertEqual(
      body([ReviewAnswerChoice(boxID: "b2", answerID: "wrong")], .wrong(actual: "1")),
      #"{"answers":[{"answerId":"wrong","boxId":"b2"}],"count":{"actual":"1","right":false}}"#)
    XCTAssertNil(body([], nil))
  }

  func testNothingIsSelectedAtFirstAndTheObjectsCanBeConfirmedAlone() throws {
    let state = try Fix.state()
    XCTAssertNil(state.selectedBoxID)
    XCTAssertNil(state.labelGrid())
    XCTAssertEqual(state.sendAction, .confirm(corrections: 0, confirmed: 2))
    XCTAssertTrue(state.sendIsQuiet)
    let begun = try XCTUnwrap(state.beginningSend())
    XCTAssertNil(begun.count, "confirming the objects says nothing about the count")
    XCTAssertEqual(begun.answers.map(\.boxID), ["b1", "b2"])
  }

  func testRightIsOneTapThatSendsTheCountAlone() throws {
    let begun = try XCTUnwrap(Fix.state().confirmingCount())
    XCTAssertEqual(begun.count, .right)
    XCTAssertEqual(begun.answers, [])
    XCTAssertTrue(begun.state.sending)
    XCTAssertNil(begun.state.confirmingCount(), "a double tap sends once")
  }

  func testWrongAsksTheNumberAndSendsNothingUntilThereIsOne() throws {
    let wrong = try Fix.state().disputingCount()
    XCTAssertTrue(wrong.asksNumber)
    XCTAssertEqual(wrong.sendAction, .chooseNumber)
    XCTAssertFalse(wrong.canSend)
    XCTAssertNil(wrong.beginningSend())
    XCTAssertEqual(wrong.choosingNumber("2"), wrong, "the counted number is not an answer")
    XCTAssertEqual(wrong.choosingNumber("9"), wrong)
    let three = wrong.choosingNumber("3")
    XCTAssertEqual(three.sendAction, .report(number: "3", corrections: 0))
    let begun = try XCTUnwrap(three.beginningSend())
    XCTAssertEqual(begun.count, .wrong(actual: "3"))
    XCTAssertEqual(begun.answers, [], "the objects nobody corrected stay to be confirmed")
    XCTAssertFalse(wrong.disputingCount().asksNumber, "a second tap takes it back")
  }

  func testANumberIsNotTakenBeforeWrong() throws {
    let state = try Fix.state()
    XCTAssertEqual(state.choosingNumber("3"), state)
  }

  func testACorrectionGoesWithTheNumberAndItsLabelsFold() throws {
    let open = try Fix.state().disputingCount().choosingNumber("1").selecting("b2")
    XCTAssertNotNil(open.labelGrid())
    let corrected = open.answeringOnScreen("wrong")
    XCTAssertNil(corrected.labelGrid())
    XCTAssertEqual(corrected.sendAction, .report(number: "1", corrections: 1))
    XCTAssertEqual(corrected.cells().map(\.isMarked), [false, true])
    let begun = try XCTUnwrap(corrected.beginningSend())
    XCTAssertEqual(begun.answers.map(\.boxID), ["b2"])
    XCTAssertEqual(begun.count, .wrong(actual: "1"))
  }

  func testASecondTapOnTheOpenObjectFoldsItsLabels() throws {
    let open = try Fix.state().selecting("b1")
    XCTAssertEqual(open.selectedBoxID, "b1")
    XCTAssertNil(open.selecting("b1").selectedBoxID)
    let usual = ReviewState(review: ReviewFixtures.set([ReviewFixtures.box("b1")]))
    XCTAssertEqual(usual.selecting("b1").selectedBoxID, "b1", "a review without a count keeps its object")
  }

  func testAFreedZoneHasNoSendButtonUntilANumberIsAsked() throws {
    let state = try Fix.state(Fix.freed)
    XCTAssertNil(state.sendAction)
    XCTAssertFalse(state.showsObjects)
    XCTAssertNil(try XCTUnwrap(state.confirmingCount()).state.sendAction, "no button comes under the finger for the time of a send")
    XCTAssertEqual(state.disputingCount().sendAction, .chooseNumber)
  }

  // MARK: the hub's answer

  func testAReportedNumberIsReadBackInTheHubsWordsAndTheObjectsStay() throws {
    let begun = try XCTUnwrap(Fix.state().disputingCount().choosingNumber("3").beginningSend())
    let done = begun.state.finishing(Fix.outcome(Fix.saved))
    XCTAssertEqual(
      done.countStanding(), ReviewCountStanding(title: "Reported: there were 3", note: "The picture goes to the Library.", isOwn: true, isRight: false))
    XCTAssertFalse(done.asksCount)
    XCTAssertFalse(done.asksNumber)
    XCTAssertEqual(done.sendAction, .confirm(corrections: 0, confirmed: 2))
    XCTAssertFalse(done.nothingLeft, "the card is there to be read, and the objects still wait")
    let objects = try XCTUnwrap(done.beginningSend())
    XCTAssertNil(objects.count, "the count is not sent again")
    let all = objects.state.finishing(.results(["b1", "b2"].map { ReviewResultEntry(boxID: $0, result: .saved) }, count: nil))
    XCTAssertTrue(all.nothingLeft)
  }

  func testTheNotificationStaysOpenWhileTheCountIsNotAnswered() throws {
    let objects = try XCTUnwrap(Fix.state().beginningSend())
    let done = objects.state.finishing(.results(["b1", "b2"].map { ReviewResultEntry(boxID: $0, result: .saved) }, count: nil))
    XCTAssertTrue(done.fullySaved)
    XCTAssertFalse(done.nothingLeft)
    XCTAssertTrue(done.asksCount)
    XCTAssertNil(done.sendAction)
    let freed = try XCTUnwrap(Fix.state(Fix.freed).confirmingCount()).state.finishing(Fix.outcome(Fix.saved))
    XCTAssertFalse(freed.nothingLeft, "what the hub said is read before anything closes")
  }

  func testAnAnswerGivenBeforeIsShownWhenItOpens() throws {
    let state = try Fix.state(Fix.changed(answered: Fix.reported))
    XCTAssertFalse(state.asksCount)
    XCTAssertEqual(state.countStanding()?.title, "Reported: there were 3")
    XCTAssertNil(state.confirmingCount())
    XCTAssertFalse(state.disputingCount().asksNumber)
  }

  func testAnotherAnswerThatStoodIsShownAndNotAsOwn() throws {
    let begun = try XCTUnwrap(Fix.state().confirmingCount())
    let done = begun.state.finishing(
      Fix.outcome(#"{"results":[],"count":{"status":"already","text":"Already answered: Reported: there were 3","answered":\#(Fix.reported)}}"#))
    XCTAssertEqual(done.countStanding()?.title, "Already answered: Reported: there were 3")
    XCTAssertEqual(done.countStanding()?.isOwn, false)
  }

  func testASendThatDidNotArriveKeepsTheChoiceAndRepeatsTheSameBody() throws {
    let begun = try XCTUnwrap(Fix.state().disputingCount().choosingNumber("1").selecting("b2").answeringOnScreen("wrong").beginningSend())
    let failed = begun.state.finishing(.notSent)
    XCTAssertTrue(failed.asksNumber)
    XCTAssertEqual(failed.number, "1")
    XCTAssertFalse(failed.showsObjects)
    XCTAssertEqual(failed.selecting("b1"), failed, "objects that are not shown are not picked on the picture either")
    XCTAssertEqual(failed.sendAction, .retry)
    XCTAssertFalse(failed.sendIsQuiet)
    XCTAssertEqual(failed.countNote(preferredLanguages: italian), "Non inviato. La tua scelta è conservata.")
    XCTAssertFalse(failed.notSent, "one line says it, not two")
    let again = try XCTUnwrap(failed.beginningSend())
    XCTAssertEqual(again.count, begun.count)
    XCTAssertEqual(again.answers, begun.answers)
    XCTAssertNil(failed.choosingNumber("4").countNote(), "another number is another answer")
  }

  func testARightThatDidNotArriveIsRepeatedAsRight() throws {
    let failed = try XCTUnwrap(Fix.state().confirmingCount()).state.finishing(.notSent)
    XCTAssertEqual(failed.sendAction, .retry)
    XCTAssertEqual(failed.beginningSend()?.count, .right)
    XCTAssertTrue(failed.disputingCount().asksNumber)
    XCTAssertNil(failed.disputingCount().countNote())
  }

  func testOnlyWhatWasRefusedIsSentAgain() throws {
    let begun = try XCTUnwrap(Fix.state().disputingCount().choosingNumber("1").selecting("b2").answeringOnScreen("wrong").beginningSend())
    let half = begun.state.finishing(
      Fix.outcome(#"{"results":[{"boxId":"b2","status":"saved"}],"count":{"status":"refused","reason":"frame","text":"Try again"}}"#))
    XCTAssertEqual(half.countNote(), "Try again")
    XCTAssertEqual(half.sendAction, .retry)
    XCTAssertEqual(half.beginningSend()?.count, .wrong(actual: "1"))
    XCTAssertEqual(half.beginningSend()?.answers, [])
    let other = begun.state.finishing(
      Fix.outcome(#"{"results":[{"boxId":"b2","status":"refused","text":"No"}],"count":{"status":"saved","text":"Reported: there was 1","answered":\#(Fix.reported)}}"#))
    XCTAssertNil(other.beginningSend()?.count)
    XCTAssertTrue(other.showsObjects)
  }

  func testARefusalThatWillNotPassOffersNoRepeat() throws {
    let begun = try XCTUnwrap(Fix.state().confirmingCount())
    let closed = begun.state.finishing(Fix.outcome(#"{"results":[],"count":{"status":"refused","reason":"no-count","text":"Nothing to ask"}}"#))
    XCTAssertEqual(closed.countNote(), "Nothing to ask")
    XCTAssertFalse(closed.asksCount)
    XCTAssertEqual(closed.sendAction, .confirm(corrections: 0, confirmed: 2))
    let expired = begun.state.finishing(Fix.outcome(#"{"results":[],"count":{"status":"refused","reason":"expired","text":"Gone"}}"#))
    XCTAssertEqual(expired.ended, .expired)
    XCTAssertNil(expired.sendAction)
  }

  func testAnExpiredCountIsSaidInOneLine() throws {
    let begun = try XCTUnwrap(Fix.state().confirmingCount())
    func lines(_ count: String) -> [String] {
      let state = begun.state.finishing(Fix.outcome(#"{"results":[],"count":\#(count)}"#))
      return [state.countNote(preferredLanguages: italian), state.endNote(preferredLanguages: italian)].compactMap { $0 }
    }
    XCTAssertEqual(lines(#"{"status":"refused","reason":"expired","text":"Gone"}"#), ["Gone"], "the hub's own words")
    let own = ReviewText.ended(.expired, preferredLanguages: italian)
    XCTAssertEqual(lines(#"{"status":"refused","reason":"expired"}"#), [own])
    XCTAssertEqual(begun.state.finishing(.unavailable).endNote(preferredLanguages: italian), own)
  }

  // MARK: what VoiceOver hears

  func testWhatCameBackForTheCountIsAnnouncedSavedOrNot() throws {
    let asked = try Fix.state().disputingCount().choosingNumber("3")
    let sent = try XCTUnwrap(asked.beginningSend()).state
    XCTAssertNil(sent.announcement(after: asked))
    XCTAssertEqual(sent.finishing(Fix.outcome(Fix.saved)).announcement(after: sent), "Reported: there were 3. The picture goes to the Library.")
    let failed = sent.finishing(.notSent)
    XCTAssertEqual(failed.announcement(after: sent, preferredLanguages: italian), ReviewText.count(.notSent, preferredLanguages: italian))
    XCTAssertNil(failed.disputingCount().announcement(after: failed), "only what came back is announced")
    let again = try XCTUnwrap(failed.beginningSend()).state
    XCTAssertNotNil(again.finishing(.notSent).announcement(after: again), "the same failure again is said again")
    let refused = sent.finishing(Fix.outcome(#"{"results":[],"count":{"status":"refused","reason":"frame","text":"Try again"}}"#))
    XCTAssertEqual(refused.announcement(after: sent), "Try again")
    let gone = sent.finishing(Fix.outcome(#"{"results":[],"count":{"status":"refused","reason":"expired","text":"Gone"}}"#))
    XCTAssertEqual(gone.announcement(after: sent), "Gone")
    XCTAssertEqual(sent.finishing(.credentialRefused).announcement(after: sent), ReviewText.ended(.credentialRefused))
  }

  func testAReplyThatSaysNothingOfTheCountIsNotASave() throws {
    let done = try XCTUnwrap(Fix.state().confirmingCount()).state.finishing(Fix.outcome(#"{"results":[]}"#))
    XCTAssertNil(done.countStanding())
    XCTAssertEqual(done.sendAction, .retry)
  }

  // MARK: words

  func testTheButtonsSayWhatTheySend() {
    func title(_ number: String, _ corrections: Int) -> String {
      ReviewText.reportTitle(number: number, corrections: corrections, preferredLanguages: italian)
    }
    XCTAssertEqual(title("3", 0), "Segnala: erano 3")
    XCTAssertEqual(title("1", 0), "Segnala: era 1")
    XCTAssertEqual(title("1", 1), "Segnala: era 1, e 1 correzione")
    XCTAssertEqual(title("6+", 2), "Segnala: erano 6+, e 2 correzioni")
    XCTAssertEqual(ReviewText.count(.chooseNumber, preferredLanguages: italian), "Scegli il numero")
    XCTAssertEqual(ReviewText.countedNumber(2, preferredLanguages: italian), "2 è il numero contato")
  }
}

/// What the views draw it with.
final class ReviewCountDrawingTests: XCTestCase {
  func testSevenNumbersStandInOneRowAndWrapOnlyForLargeText() {
    XCTAssertEqual(ReviewPanelLayout.numberColumns(widest: 24, width: 360), 7)
    XCTAssertEqual(ReviewPanelLayout.numberColumns(widest: 60, width: 360), 4)
  }

  func testOnlyACountWithoutAFrameTakesTheNotificationsOwnPicture() throws {
    XCTAssertTrue(try ReviewCountFixtures.state(ReviewCountFixtures.freed).takesStandIn)
    XCTAssertFalse(try ReviewCountFixtures.state().takesStandIn)
  }

  /// The controller is UIKit, which this package does not build: its call alone is read from the source.
  func testTheControllerHandsThatPictureOver() throws {
    let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    let code = try String(contentsOf: root.appendingPathComponent("ContentExtension/NotificationViewController.swift"), encoding: .utf8)
    XCTAssertTrue(code.contains("review?.standIn("))
  }
}
