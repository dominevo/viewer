import XCTest

@testable import PushKitCore

/// The answer block's state (planning#1504): one step at a time, one answer per step, the marking, the end.
final class AskStateTests: XCTestCase {
  private func block() throws -> AskBlock {
    try XCTUnwrap(NotificationContentWire.decode(try Fixtures.data("content/ask-word-and-preposition.json")).get().ask)
  }

  private func plainBlock() -> AskBlock {
    AskBlock(
      steps: [
        AskStep(
          id: "series", prompt: "Keep telling you?", subject: "A series", progress: nil,
          choices: [AskChoice(id: "yes", text: "Yes"), AskChoice(id: "no", text: "No")], correct: nil, reveal: nil)
      ], nextLabel: "Next", finishLabel: "Done", endTitles: ["Noted"], openLabel: nil)
  }

  private func step(_ state: AskState, file: StaticString = #filePath, line: UInt = #line) -> AskState.Step {
    if case .step(let step) = state.phase { return step }
    XCTFail("not on a step", file: file, line: line)
    return AskState.Step(id: "", prompt: "", subject: "", progress: nil, choices: [], isAnswered: false, reveal: nil, advanceLabel: "")
  }

  private func end(_ state: AskState, file: StaticString = #filePath, line: UInt = #line) -> AskState.End? {
    if case .end(let end) = state.phase { return end }
    XCTFail("not at the end", file: file, line: line)
    return nil
  }

  private func marks(_ state: AskState) -> [AskState.Mark] { step(state).choices.map(\.mark) }

  // MARK: a step

  func testItStartsOnTheFirstStepWithNothingMarkedAndNoWayOn() throws {
    let start = AskState(block: try block())
    let first = step(start)
    XCTAssertEqual(first.id, "w:haus")
    XCTAssertEqual(first.prompt, "What does it mean?")
    XCTAssertEqual(first.subject, "das Haus")
    XCTAssertEqual(first.progress, "1 of 2")
    XCTAssertEqual(first.choices.map(\.text), ["la strada", "la casa", "il cane"])
    XCTAssertEqual(marks(start), [.idle, .idle, .idle])
    XCTAssertFalse(first.isAnswered)
    XCTAssertEqual(start.advancing(), start, "there is no next before an answer")
  }

  func testTheRightChoiceIsMarkedRightAndTheOthersStepBack() throws {
    let chosen = AskState(block: try block()).choosing("b")
    XCTAssertEqual(chosen.answer, AskState.Made(step: "w:haus", choice: "b"))
    XCTAssertEqual(marks(chosen.state), [.dimmed, .right, .dimmed])
    XCTAssertTrue(step(chosen.state).isAnswered)
    XCTAssertEqual(step(chosen.state).advanceLabel, "Next")
  }

  func testAWrongChoiceIsMarkedWrongAndTheRightOneIsShown() throws {
    let chosen = AskState(block: try block()).choosing("a")
    XCTAssertEqual(chosen.answer, AskState.Made(step: "w:haus", choice: "a"))
    XCTAssertEqual(marks(chosen.state), [.wrong, .answer, .dimmed])
  }

  func testAStepWithoutCorrectMarksTheChoicePlainly() {
    let chosen = AskState(block: plainBlock()).choosing("no")
    XCTAssertEqual(marks(chosen.state), [.dimmed, .plain])
    XCTAssertEqual(step(chosen.state).advanceLabel, "Done", "the only step is the last")
  }

  func testOneAnswerPerStepAndNoChangeAfterIt() throws {
    let first = AskState(block: try block()).choosing("a")
    let again = first.state.choosing("b")
    XCTAssertNil(again.answer, "nothing more is sent for this step")
    XCTAssertEqual(again.state, first.state)
    XCTAssertEqual(marks(again.state), [.wrong, .answer, .dimmed])
  }

  func testAChoiceTheStepDoesNotHaveChangesNothing() throws {
    let start = AskState(block: try block())
    let chosen = start.choosing("nope")
    XCTAssertNil(chosen.answer)
    XCTAssertEqual(chosen.state, start)
  }

  // MARK: reveal and next

  func testTheRevealIsTheSteps_ShownByTheViewOnlyOnceAnswered() throws {
    let second = AskState(block: try block()).choosing("b").state.advancing()
    XCTAssertEqual(step(second).id, "p:warten-auf")
    XCTAssertEqual(step(second).subject, "Ich warte ___ den Bus.")
    XCTAssertEqual(step(second).reveal, "Ich warte auf den Bus.")
    XCTAssertFalse(step(second).isAnswered)
    XCTAssertEqual(step(second).advanceLabel, "See the result", "the last step ends the block")
    let answered = second.choosing("c").state
    XCTAssertTrue(step(answered).isAnswered)
    XCTAssertEqual(marks(answered), [.answer, .dimmed, .wrong])
  }

  // MARK: the end

  func testTheEndHasTheTitleOfTheScoreTheWordsAndTheOpenLabel() throws {
    let done = AskState(block: try block()).choosing("b").state.advancing().choosing("c").state.advancing()
    let summary = try XCTUnwrap(end(done))
    XCTAssertEqual(summary.title, "1 of 2 right")
    XCTAssertEqual(
      summary.rows,
      [
        AskState.Row(id: "w:haus", subject: "das Haus", answer: "la casa", mark: .right),
        AskState.Row(id: "p:warten-auf", subject: "Ich warte ___ den Bus.", answer: "auf", mark: .wrong),
      ])
    XCTAssertEqual(summary.openLabel, "Continue the review")
    XCTAssertEqual(done.advancing(), done)
    XCTAssertNil(done.choosing("a").answer, "nothing is answered at the end")
  }

  func testEveryScoreHasItsOwnTitle() throws {
    let none = AskState(block: try block()).choosing("a").state.advancing().choosing("b").state.advancing()
    XCTAssertEqual(end(none)?.title, "0 of 2 right")
    let all = AskState(block: try block()).choosing("b").state.advancing().choosing("a").state.advancing()
    XCTAssertEqual(end(all)?.title, "2 of 2 right")
  }

  func testAnUnscoredBlockEndsOnItsOnlyTitleWithThePlainChoice() {
    let done = AskState(block: plainBlock()).choosing("yes").state.advancing()
    XCTAssertEqual(end(done)?.title, "Noted")
    XCTAssertEqual(end(done)?.rows, [AskState.Row(id: "series", subject: "A series", answer: "Yes", mark: .plain)])
    XCTAssertNil(end(done)?.openLabel)
  }

  // MARK: restoring

  func testRestoringOpensOnTheFirstStepNotYetAnswered() throws {
    let restored = AskState(block: try block()).restoring([AskState.Made(step: "w:haus", choice: "a")])
    XCTAssertEqual(step(restored).id, "p:warten-auf")
    XCTAssertFalse(step(restored).isAnswered)
    let finished = restored.choosing("a").state.advancing()
    XCTAssertEqual(end(finished)?.title, "1 of 2 right", "the restored answer counts in the score")
  }

  func testRestoringEverythingOpensOnTheEnd() throws {
    let restored = AskState(block: try block()).restoring([
      AskState.Made(step: "p:warten-auf", choice: "a"), AskState.Made(step: "w:haus", choice: "b"),
    ])
    XCTAssertEqual(end(restored)?.title, "2 of 2 right")
  }

  func testRestoringIgnoresWhatTheBlockDoesNotHave() throws {
    let start = AskState(block: try block())
    let restored = start.restoring([AskState.Made(step: "x", choice: "a"), AskState.Made(step: "w:haus", choice: "zzz")])
    XCTAssertEqual(step(restored).id, "w:haus")
    XCTAssertFalse(step(restored).isAnswered)
  }

  func testALateRestoreNeverMovesAPersonWhoAlreadyAnswered() throws {
    let touched = AskState(block: try block()).choosing("b").state
    let restored = touched.restoring([AskState.Made(step: "p:warten-auf", choice: "a")])
    XCTAssertEqual(step(restored).id, "w:haus", "still on the step they are looking at")
    XCTAssertEqual(marks(restored), [.dimmed, .right, .dimmed])
    let next = restored.advancing()
    XCTAssertTrue(step(next).isAnswered, "the next step arrives already answered")
    XCTAssertEqual(marks(next), [.right, .dimmed, .dimmed])
  }

  func testTheChoiceThatStandsOnTheHubReplacesTheLocalOneInPlace() throws {
    let local = AskState(block: try block()).choosing("b").state
    let standing = local.standing(step: "w:haus", choice: "a")
    XCTAssertEqual(step(standing).id, "w:haus")
    XCTAssertEqual(marks(standing), [.wrong, .answer, .dimmed], "the hub's first answer is the one shown")
    XCTAssertEqual(local.standing(step: "w:haus", choice: "b"), local)
    XCTAssertEqual(local.standing(step: "w:haus", choice: "nope"), local)
    let done = standing.advancing().choosing("a").state.advancing()
    XCTAssertEqual(end(done)?.title, "1 of 2 right")
  }
}
