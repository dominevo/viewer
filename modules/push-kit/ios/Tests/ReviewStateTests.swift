import XCTest

@testable import PushKitCore

final class ReviewStateTests: XCTestCase {
  private func state(subject: String? = "b1", answered: ReviewAnswered? = nil) -> ReviewState {
    ReviewState(
      review: ReviewFixtures.set(
        [ReviewFixtures.box("b1"), ReviewFixtures.box("b2", "animal", x: 0.6, answered: answered)], subject: subject))
  }

  // MARK: start

  func testTheSubjectIsSelected() {
    XCTAssertEqual(state().selectedBoxID, "b1")
    XCTAssertEqual(state(subject: "b2").selectedBoxID, "b2")
  }

  func testWithoutASubjectTheFirstUnansweredBoxIsSelected() {
    let set = ReviewFixtures.set([
      ReviewFixtures.box("b1", answered: ReviewAnswered(answerID: "wrong")), ReviewFixtures.box("b2"),
    ])
    XCTAssertEqual(ReviewState(review: set).selectedBoxID, "b2")
    let allDone = ReviewFixtures.set([ReviewFixtures.box("b1", answered: ReviewAnswered(answerID: "wrong"))])
    XCTAssertEqual(ReviewState(review: allDone).selectedBoxID, "b1")
    XCTAssertTrue(ReviewState(review: allDone).allAnswered)
  }

  // MARK: selecting

  func testATapSelectsAnyBoxOfTheSetAndOnlyThose() {
    XCTAssertEqual(state().selecting("b2").selectedBoxID, "b2")
    XCTAssertEqual(state().selecting("b2").selecting("b1").selectedBoxID, "b1")
    XCTAssertEqual(state().selecting("nope").selectedBoxID, "b1")
  }

  // MARK: choosing

  func testAChoiceIsPerBoxAndTappingItAgainTakesItBack() {
    var current = state().selecting("b1").choosing("correct")
    XCTAssertEqual(current.sendable, [ReviewAnswerChoice(boxID: "b1", answerID: "correct")])
    current = current.selecting("b2").choosing("wrong")
    XCTAssertEqual(current.sendable.map(\.boxID), ["b1", "b2"])
    XCTAssertEqual(current.choosing("wrong").sendable.map(\.boxID), ["b1"])
    XCTAssertEqual(current.choosing("not-listed").sendable.count, 2, "an answer the box does not list is ignored")
  }

  func testAnAnsweredBoxIsShownAnsweredAndIsNotSendable() {
    let current = state(answered: ReviewAnswered(answerID: "wrong", text: nil)).selecting("b2").choosing("correct")
    XCTAssertTrue(current.isAnswered("b2"))
    XCTAssertEqual(current.answered("b2")?.text, "Nothing there", "the box's own wording fills a missing text")
    XCTAssertTrue(current.sendable.isEmpty)
    XCTAssertFalse(current.canSend)
  }

  func testNothingChosenMeansNothingToSend() {
    XCTAssertFalse(state().canSend)
    XCTAssertNil(state().beginningSend())
  }

  // MARK: sending

  func testASecondSendWhileOneRunsIsRefused() throws {
    let chosen = state().selecting("b1").choosing("correct")
    let started = try XCTUnwrap(chosen.beginningSend())
    XCTAssertTrue(started.state.sending)
    XCTAssertEqual(started.answers, [ReviewAnswerChoice(boxID: "b1", answerID: "correct")])
    XCTAssertNil(started.state.beginningSend(), "a double tap never sends twice")
    XCTAssertEqual(started.state.choosing("wrong").sendable, started.state.sendable, "choices are frozen while sending")
  }

  func testPerBoxResultsSettleSavedAlreadyAndRefused() throws {
    let chosen = state().selecting("b1").choosing("correct").selecting("b2").choosing("wrong")
    let started = try XCTUnwrap(chosen.beginningSend())
    let done = started.state.finishing(
      .results([
        ReviewResultEntry(boxID: "b1", result: .saved),
        ReviewResultEntry(boxID: "b2", result: .refused(text: "The training budget is full")),
      ]))
    XCTAssertFalse(done.sending)
    XCTAssertEqual(done.results["b1"], .saved(answerID: "correct"))
    XCTAssertTrue(done.isAnswered("b1"))
    XCTAssertEqual(done.answered("b1")?.text, "Correct")
    XCTAssertEqual(done.results["b2"], .refused(text: "The training budget is full"))
    XCTAssertFalse(done.isAnswered("b2"))
    XCTAssertEqual(done.sendable, [ReviewAnswerChoice(boxID: "b2", answerID: "wrong")], "a refused box can go again")
    // Choosing a different answer for the refused box clears its refusal line.
    XCTAssertNil(done.selecting("b2").choosing("correct").results["b2"])
  }

  func testAnAlreadyAnsweredBoxShowsTheAnswerThatStands() throws {
    let chosen = state().selecting("b1").choosing("correct")
    let started = try XCTUnwrap(chosen.beginningSend())
    let done = started.state.finishing(
      .results([ReviewResultEntry(boxID: "b1", result: .already(ReviewAnswered(answerID: "wrong", text: "Nothing there")))]))
    XCTAssertEqual(done.answered("b1"), ReviewAnswered(answerID: "wrong", text: "Nothing there"))
    XCTAssertTrue(done.sendable.isEmpty)
  }

  func testABoxTheHubLeftOutKeepsItsChoiceSoARepeatIsSafe() throws {
    let started = try XCTUnwrap(state().selecting("b1").choosing("correct").beginningSend())
    let done = started.state.finishing(.results([]))
    XCTAssertEqual(done.sendable.count, 1)
    XCTAssertFalse(done.isAnswered("b1"))
  }

  func testAFailedSendKeepsTheChoicesSaysItWasNotSentAndCanRetry() throws {
    let started = try XCTUnwrap(state().selecting("b1").choosing("correct").beginningSend())
    let failed = started.state.finishing(.notSent)
    XCTAssertTrue(failed.notSent)
    XCTAssertFalse(failed.sending)
    XCTAssertEqual(failed.sendable.count, 1)
    let retry = try XCTUnwrap(failed.beginningSend())
    XCTAssertFalse(retry.state.notSent, "the notice goes away when the retry starts")
  }

  func testAnExpiredSetStopsSending() throws {
    let started = try XCTUnwrap(state().selecting("b1").choosing("correct").beginningSend())
    let gone = started.state.finishing(.unavailable)
    XCTAssertEqual(gone.ended, .expired)
    XCTAssertFalse(gone.canSend)
  }

  func testARefusedCredentialStopsSendingWithWordsOfItsOwn() throws {
    let started = try XCTUnwrap(state().selecting("b1").choosing("correct").beginningSend())
    let denied = started.state.finishing(.credentialRefused)
    XCTAssertEqual(denied.ended, .credentialRefused)
    XCTAssertFalse(denied.canSend)
    XCTAssertEqual(denied.choosing("wrong"), denied)
    XCTAssertNil(denied.answering("correct"))
    XCTAssertEqual(ReviewText.ended(.expired, preferredLanguages: ["en"]), "This review is no longer available")
    XCTAssertEqual(ReviewText.ended(.credentialRefused, preferredLanguages: ["en"]), "Not saved. The hub doesn't let this device answer.")
    XCTAssertEqual(
      ReviewText.ended(.credentialRefused, preferredLanguages: ["it"]), "Non salvato. L'hub non permette a questo dispositivo di rispondere.")
    XCTAssertEqual(ReviewText.text(.notAllowed, preferredLanguages: ["en"]), "Not allowed")
    XCTAssertEqual(ReviewText.text(.notAllowed, preferredLanguages: ["it"]), "Non consentito")
  }

  func testARequestTheHubWouldNotTakeSaysNotSavedAndLeavesThePanelUsable() throws {
    let started = try XCTUnwrap(state().selecting("b1").choosing("correct").beginningSend())
    let refused = started.state.finishing(.refused)
    XCTAssertNil(refused.ended, "the set is still there")
    XCTAssertFalse(refused.sending)
    XCTAssertFalse(refused.notSent, "it reached the hub: this is not the network's line")
    XCTAssertEqual(refused.results["b1"], .refused(text: nil))
    XCTAssertEqual(ReviewText.resultLine(.refused(text: nil), preferredLanguages: ["en"]), "Not saved")
    XCTAssertTrue(refused.canSend)
    XCTAssertEqual(refused.sendable, [ReviewAnswerChoice(boxID: "b1", answerID: "correct")], "the choice stays")
    XCTAssertNil(refused.choosing("correct").results["b1"], "changing the choice takes the line away")
    XCTAssertNotNil(refused.beginningSend())
  }

  func testAnAnswerForTheWrongPhaseIsIgnored() {
    XCTAssertEqual(state().finishing(.notSent), state(), "a result with no send running changes nothing")
  }

  func testMoreAnswersAreRevealedPerBox() {
    let open = state().selecting("b1").revealingMore()
    XCTAssertTrue(open.moreShown.contains("b1"))
    XCTAssertFalse(open.moreShown.contains("b2"))
  }
}

final class ReviewTextTests: XCTestCase {
  func testTheSummaryHasTheClassAndTheScore() {
    XCTAssertEqual(ReviewText.summary(of: ReviewFixtures.box("b1"), preferredLanguages: ["en"]), "Person 87%")
    let unscored = ReviewBox(id: "x", className: "dog", bbox: ReviewBBox(x: 0, y: 0, w: 1, h: 1), answers: [])
    XCTAssertEqual(ReviewText.summary(of: unscored, preferredLanguages: ["en"]), "Dog")
  }

  func testAKnownClassIsSaidInTheReadersLanguageAndAnyOtherLabelAsReceived() {
    func name(_ className: String, _ label: String? = nil, _ language: String = "it") -> String {
      let box = ReviewBox(id: "x", className: className, label: label, score: 0.71, bbox: ReviewBBox(x: 0, y: 0, w: 1, h: 1), answers: [])
      return ReviewText.name(of: box, preferredLanguages: [language])
    }
    XCTAssertEqual(name("dog"), "Cane")
    XCTAssertEqual(name("dog", nil, "en"), "Dog")
    XCTAssertEqual(name("dog", "Dog"), "Cane", "the class itself, written with a capital")
    XCTAssertEqual(name("animal", "dog"), "Cane", "the finer class is a class too")
    XCTAssertEqual(name("person", "Alice"), "Alice")
    XCTAssertEqual(name("person", "Bear"), "Bear", "a name that happens to be a class is a name")
    XCTAssertEqual(name("hovercraft"), "hovercraft")
    let dog = ReviewBox(id: "x", className: "dog", score: 0.71, bbox: ReviewBBox(x: 0, y: 0, w: 1, h: 1), answers: [])
    XCTAssertEqual(ReviewText.summary(of: dog, preferredLanguages: ["it"]), "Cane 71%")
    XCTAssertEqual(ReviewText.accessibilityLabel(of: dog, answered: nil, preferredLanguages: ["it"]), "Cane, 71 per cento")
  }

  func testTheSendButtonCountsMoreThanOneAnswer() {
    XCTAssertEqual(ReviewText.sendTitle(count: 1, preferredLanguages: ["en"]), "Send")
    XCTAssertEqual(ReviewText.sendTitle(count: 2, preferredLanguages: ["en"]), "Send 2 answers")
    XCTAssertEqual(ReviewText.sendTitle(count: 2, preferredLanguages: ["it"]), "Invia 2 risposte")
  }

  func testTheHubsRefusalTextIsShownAsReceived() {
    XCTAssertEqual(ReviewText.resultLine(.refused(text: "Il budget è esaurito"), preferredLanguages: ["en"]), "Il budget è esaurito")
    XCTAssertEqual(ReviewText.resultLine(.refused(text: nil), preferredLanguages: ["en"]), "Not saved")
  }

  func testBoxesAreNamedForVoiceOver() {
    let box = ReviewFixtures.box("b1")
    XCTAssertEqual(ReviewText.accessibilityLabel(of: box, answered: nil, preferredLanguages: ["en"]), "Person, 87 percent")
    XCTAssertEqual(
      ReviewText.accessibilityLabel(of: box, answered: ReviewAnswered(answerID: "correct", text: "Correct"), preferredLanguages: ["en"]),
      "Person, answered: Correct")
  }

  func testAnAnswerTheSetDoesNotListIsDrawnByItsTextNeverItsId() {
    let pushed = ReviewAnswered(answerID: "wrong-label", text: "Wrong label")
    XCTAssertEqual(ReviewText.answeredLine(pushed, preferredLanguages: ["en"]), "Answered: Wrong label")
    let bare = ReviewAnswered(answerID: "wrong-label", text: nil)
    XCTAssertEqual(ReviewText.answeredLine(bare, preferredLanguages: ["en"]), "Already answered")
  }
}
