import XCTest

@testable import PushKitCore

/// The one panel slot under the strip (planning#1499): which panel the selected picture puts there, and what each part of
/// either one does with its place.
final class NotificationPanelTests: XCTestCase {
  func testTheReviewPictureShowsTheReviewPanelAndEveryOtherOneTheGeneral() {
    XCTAssertEqual(NotificationPanel.shown(selected: MediaTileModel.reviewTileID), .review)
    for other in ["live", "m0", "m3", "attachment", nil] {
      XCTAssertEqual(NotificationPanel.shown(selected: other), .general, other ?? "nothing selected")
    }
  }

  func testAPartOfTheOtherPanelTakesNoPlaceAndKeepsItsStateForWhenItIsBack() {
    let parts: [ContentSizing.PartState] = [.loaded(120), .loading(reserved: 72, observed: 0), .failed, .hidden]
    for part in parts {
      XCTAssertEqual(NotificationPanel.review.part(part, of: .general), .hidden)
      XCTAssertEqual(NotificationPanel.general.part(part, of: .review), .hidden)
      XCTAssertEqual(NotificationPanel.general.part(part, of: .general), part)
      XCTAssertEqual(NotificationPanel.review.part(part, of: .review), part)
    }
  }

  func testTheHeightIsThatOfThePanelOnScreenAlone() {
    func total(_ panel: NotificationPanel) -> Double {
      ContentSizing.totalHeight(
        states: [
          .loaded(200), panel.part(.loaded(90), of: .general), panel.part(.loaded(72), of: .general), panel.part(.loaded(210), of: .review),
        ], waited: 0)
    }
    XCTAssertEqual(total(.general), 200 + 90 + 72 + 2 * ContentSizing.spacing + ContentSizing.bottomPadding)
    XCTAssertEqual(total(.review), 200 + 210 + ContentSizing.spacing + ContentSizing.bottomPadding)
  }
}

final class ReviewPhaseTests: XCTestCase {
  func testAReferenceWithCredentialsLoadsFromTheStartAndAnythingElseHasNoTile() {
    XCTAssertEqual(ReviewPhase.atOpen(hasReference: true, hasCredentials: true), .loading)
    XCTAssertEqual(ReviewPhase.atOpen(hasReference: false, hasCredentials: true), .absent)
    XCTAssertEqual(ReviewPhase.atOpen(hasReference: true, hasCredentials: false), .absent)
    XCTAssertFalse(ReviewPhase.absent.hasTile)
    for phase in [ReviewPhase.loading, .ready, .failed, .gone] { XCTAssertTrue(phase.hasTile) }
  }

  func testAnExpiredReviewIsGoneAndEveryOtherFailureCanBeAskedAgain() {
    XCTAssertEqual(ReviewPhase.after(.gone), .gone)
    XCTAssertFalse(ReviewPhase.gone.canRetry)
    for failure in [ReviewClient.LoadFailure.unauthorized, .refused("no-access"), .rejected("x"), .unavailable("x")] {
      XCTAssertEqual(ReviewPhase.after(failure), .failed)
    }
    XCTAssertTrue(ReviewPhase.failed.canRetry)
    XCTAssertFalse(ReviewPhase.loading.canRetry, "one read at a time")
    XCTAssertFalse(ReviewPhase.ready.canRetry)
  }

  func testOnlyAReviewOnItsWayOrThereCanBeSelected() {
    XCTAssertTrue(ReviewPhase.loading.canBeSelected)
    XCTAssertTrue(ReviewPhase.ready.canBeSelected)
    for phase in [ReviewPhase.absent, .failed, .gone] { XCTAssertFalse(phase.canBeSelected) }
  }
}

final class ReviewCellsTests: XCTestCase {
  private func state() -> ReviewState {
    ReviewState(review: ReviewFixtures.set([ReviewFixtures.box("b1"), ReviewFixtures.box("b2", "animal", x: 0.6)], subject: "b2"))
  }

  func testEveryObjectHasACellInTheHubsOrderAndTheNotifiedOneIsSelected() {
    let cells = state().cells(preferredLanguages: ["en"])
    XCTAssertEqual(cells.map(\.id), ["b1", "b2"])
    XCTAssertEqual(cells.map(\.isSelected), [false, true])
    XCTAssertEqual(cells[0].title, "person 87%")
    XCTAssertNil(cells[0].detail)
  }

  func testTheCellSaysTheChosenAnswerAndKeepsItWhenAnotherObjectIsSelected() {
    let cells = state().choosing("wrong").selecting("b1").cells(preferredLanguages: ["en"])
    XCTAssertEqual(cells[1].detail, ReviewCell.Detail(text: "Nothing there", tone: .chosen))
    XCTAssertEqual(cells.map(\.isSelected), [true, false])
    XCTAssertNil(cells[0].detail)
  }

  func testTheCellSaysHowASendEnded() throws {
    let started = try XCTUnwrap(state().choosing("wrong").selecting("b1").choosing("correct").beginningSend())
    let cells = started.state.finishing(
      .results([
        ReviewResultEntry(boxID: "b1", result: .saved), ReviewResultEntry(boxID: "b2", result: .refused(text: "Budget pieno")),
      ])
    ).cells(preferredLanguages: ["en"])
    XCTAssertEqual(cells[0].detail, ReviewCell.Detail(text: "Saved", tone: .settled))
    XCTAssertEqual(cells[1].detail, ReviewCell.Detail(text: "Budget pieno", tone: .refused))
  }

  func testAnObjectAnsweredBeforeSaysItsAnswer() {
    let set = ReviewFixtures.set([ReviewFixtures.box("b1", answered: ReviewAnswered(answerID: "wrong"))])
    let cell = ReviewState(review: set).cells(preferredLanguages: ["en"])[0]
    XCTAssertEqual(cell.detail, ReviewCell.Detail(text: "Answered: Nothing there", tone: .settled))
  }

  // MARK: Send

  func testSendSaysWhatItDoes() throws {
    XCTAssertEqual(state().sendAction, .send(count: 0))
    let chosen = state().choosing("wrong").selecting("b1").choosing("correct")
    XCTAssertEqual(chosen.sendAction, .send(count: 2))
    let started = try XCTUnwrap(chosen.beginningSend())
    XCTAssertEqual(started.state.sendAction, .sending)
    XCTAssertFalse(started.state.canSend)
    XCTAssertEqual(started.state.finishing(.notSent).sendAction, .retry)
    XCTAssertEqual(started.state.finishing(.refused).sendAction, .retry)
    XCTAssertNil(started.state.finishing(.unavailable).sendAction, "an expired set cannot be sent again")
    let all = started.state.finishing(.results(["b1", "b2"].map { ReviewResultEntry(boxID: $0, result: .saved) }))
    XCTAssertNil(all.sendAction, "nothing is left to answer")
  }

  func testAnswersPartlyRefusedOfferTheRetryAndANewChoiceSendsAgain() throws {
    let started = try XCTUnwrap(state().choosing("wrong").beginningSend())
    let refused = started.state.finishing(.results([ReviewResultEntry(boxID: "b2", result: .refused(text: nil))]))
    XCTAssertEqual(refused.sendAction, .retry)
    XCTAssertEqual(refused.choosing("correct").sendAction, .send(count: 1))
  }

  // MARK: the end of a send

  func testOnlyASendWhoseEveryAnswerIsSavedIsComplete() throws {
    let started = try XCTUnwrap(state().choosing("wrong").selecting("b1").choosing("correct").beginningSend()).state
    func after(_ first: ReviewWireResult, _ second: ReviewWireResult?) -> Bool {
      let entries = [ReviewResultEntry(boxID: "b1", result: first)] + (second.map { [ReviewResultEntry(boxID: "b2", result: $0)] } ?? [])
      return started.finishing(.results(entries)).fullySaved
    }
    XCTAssertFalse(started.fullySaved)
    XCTAssertTrue(after(.saved, .saved))
    XCTAssertTrue(after(.saved, .already(nil)), "somebody answered first: that is done too")
    XCTAssertFalse(after(.saved, .refused(text: nil)))
    XCTAssertFalse(after(.saved, nil), "the hub said nothing of the second one")
    for outcome in [ReviewSendOutcome.notSent, .refused, .unavailable] { XCTAssertFalse(started.finishing(outcome).fullySaved) }
  }

  func testAnUnansweredObjectDoesNotHoldTheNotificationOpen() throws {
    let started = try XCTUnwrap(state().choosing("wrong").beginningSend()).state
    XCTAssertTrue(started.finishing(.results([ReviewResultEntry(boxID: "b2", result: .saved)])).fullySaved)
  }

  func testTheRetryOfTheRefusedRestCompletesTheSend() throws {
    let started = try XCTUnwrap(state().choosing("wrong").selecting("b1").choosing("correct").beginningSend()).state
    let part = started.finishing(
      .results([ReviewResultEntry(boxID: "b1", result: .saved), ReviewResultEntry(boxID: "b2", result: .refused(text: nil))]))
    let retry = try XCTUnwrap(part.beginningSend())
    XCTAssertEqual(retry.answers.map(\.boxID), ["b2"])
    XCTAssertTrue(retry.state.finishing(.results([ReviewResultEntry(boxID: "b2", result: .saved)])).fullySaved)
  }

  func testASecondSendThatFailsIsNotCompleteBecauseTheFirstWas() throws {
    let first = try XCTUnwrap(state().choosing("wrong").beginningSend()).state
      .finishing(.results([ReviewResultEntry(boxID: "b2", result: .saved)]))
    let second = try XCTUnwrap(first.selecting("b1").choosing("correct").beginningSend()).state
    XCTAssertFalse(second.finishing(.notSent).fullySaved)
  }

  func testAReviewAnsweredBeforeItWasOpenedIsNotASend() {
    let set = ReviewFixtures.set([ReviewFixtures.box("b1", answered: ReviewAnswered(answerID: "wrong"))])
    XCTAssertFalse(ReviewState(review: set).fullySaved)
  }
}

final class ReviewPanelLayoutTests: XCTestCase {
  private let width = 361.0

  /// The device grid's own frames for as many cells: the review panel must sit exactly there.
  private func grid(_ count: Int) -> [ReviewRect] {
    ControlGrid.cellFrames(rowHeights: Array(repeating: 64, count: (count + 1) / 2), count: count, width: width)
  }

  func testTheObjectCellsAreWhereTheDeviceGridPutsItsOwn() {
    for count in [2, 3, 8] {
      let placed = ReviewPanelLayout.place([.cells(heights: Array(repeating: 40, count: count), minimum: 64)], width: width)
      XCTAssertEqual(placed.frames, [grid(count)])
      XCTAssertEqual(placed.height, ControlGrid.height(count: count, width: width))
    }
  }

  func testOneObjectTakesTheWholeRowInsideTheSameMargins() {
    let placed = ReviewPanelLayout.place([.cells(heights: [40], minimum: 64)], width: width)
    let both = grid(2)
    XCTAssertEqual(placed.frames, [[ReviewRect(x: both[0].x, y: both[0].y, width: both[1].x + both[1].width - both[0].x, height: 64)]])
  }

  func testARowIsAsTallAsItsTallestCell() {
    let placed = ReviewPanelLayout.place([.cells(heights: [40, 90, 40], minimum: 64)], width: width)
    XCTAssertEqual(placed.frames[0].map(\.height), [90, 90, 64])
  }

  func testChipsAndSendStayInsideTheGridsMarginsAndNothingOverlaps() {
    let chips = [120.0, 140, 90, 900, 60].map { ReviewPanelLayout.Size(width: $0, height: 44) }
    let placed = ReviewPanelLayout.place(
      [.cells(heights: [40, 40], minimum: 64), .chips(chips), .line(height: 20), .line(height: 44)], width: width)
    let left = grid(2)[0].x, right = grid(2)[1].x + grid(2)[1].width
    let all = placed.frames.flatMap { $0 }
    for frame in all {
      XCTAssertGreaterThanOrEqual(frame.x, left)
      XCTAssertLessThanOrEqual(frame.x + frame.width, right + 0.001)
      XCTAssertLessThanOrEqual(frame.y + frame.height, placed.height - ControlGrid.verticalPadding + 0.001)
    }
    for (index, first) in all.enumerated() {
      for second in all[(index + 1)...] {
        let apart = first.x + first.width <= second.x || second.x + second.width <= first.x || first.y + first.height <= second.y
          || second.y + second.height <= first.y
        XCTAssertTrue(apart, "\(first) \(second)")
      }
    }
    let send = placed.frames[3][0]
    XCTAssertEqual(send.x, left)
    XCTAssertEqual(send.x + send.width, right, accuracy: 0.001)
  }

  func testTheSpaceHeldWhileLoadingIsThatOfAUsualPanel() {
    let usual = ReviewPanelLayout.place(
      [
        .cells(heights: [40, 40], minimum: 64),
        .chips(Array(repeating: ReviewPanelLayout.Size(width: 150, height: 44), count: 4)), .line(height: 44),
      ], width: width)
    XCTAssertEqual(ReviewPanelLayout.reservedHeight(rowHeight: 64, tapHeight: 44), usual.height)
    let block = ReviewPanelLayout.reservedFrame(width: width, rowHeight: 64, tapHeight: 44)
    XCTAssertEqual(block.x, grid(2)[0].x)
    XCTAssertEqual(block.y, grid(2)[0].y)
    XCTAssertEqual(block.x + block.width, grid(2)[1].x + grid(2)[1].width, accuracy: 0.001)
  }
}

/// The extension's own wiring, which no spec runs.
final class ReviewPanelWiringTests: XCTestCase {
  private func code(_ file: String) throws -> String {
    let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    return try String(contentsOf: root.appendingPathComponent(file), encoding: .utf8)
      .split(separator: "\n").filter { !$0.trimmingCharacters(in: .whitespaces).hasPrefix("//") }
      .joined(separator: " ").split(whereSeparator: \.isWhitespace).joined(separator: " ")
  }
  private let controller = "ContentExtension/NotificationViewController.swift"

  func testEveryPartUnderTheStripAsksTheSamePanel() throws {
    let code = try code(controller)
    XCTAssertTrue(code.contains("let panel = NotificationPanel.shown(selected: session?.selectedID)"))
    XCTAssertTrue(code.contains("controls?.setSuppressed(panel == .review)"))
    XCTAssertEqual(code.components(separatedBy: ", of: .general)").count, 4, "the content area, the answer block and the controls")
    XCTAssertEqual(code.components(separatedBy: ", of: .review)").count, 2)
  }

  func testTheGridAndTheReviewPanelTakeTheirPlaceFromTheSameRule() throws {
    XCTAssertTrue(try code("ContentExtension/ControlGridView.swift").contains("ControlGrid.cellFrames("))
    XCTAssertTrue(try code("ContentExtension/ReviewPanelView.swift").contains("ReviewPanelLayout.place("))
  }

  /// A button of the list and the panel's Send end the notification through one function, by the same rule.
  func testAFullSaveClosesTheNotificationWhereAButtonDoes() throws {
    let code = try code(controller)
    XCTAssertTrue(code.contains("review.onFullySaved = { [weak self] in self?.end(.close) }"))
    XCTAssertTrue(code.contains("self.end(outcome.tapEnd, answering: completion)"))
    XCTAssertEqual(code.components(separatedBy: "dismissNotificationContentExtension()").count, 2)
  }

  func testALateAnswerOfAnotherNotificationIsDroppedBeforeItCanCloseThisOne() throws {
    let code = try code("ContentExtension/ReviewCoordinator.swift")
    let send = try XCTUnwrap(code.range(of: "ReviewClient.submit("))
    let rest = code[send.upperBound...]
    let guarded = try XCTUnwrap(rest.range(of: "self.generation.isCurrent(token)"))
    let close = try XCTUnwrap(rest.range(of: "if finished.fullySaved { self.onFullySaved?() }"))
    XCTAssertLessThan(guarded.lowerBound, close.lowerBound)
    XCTAssertEqual(code.components(separatedBy: "onFullySaved?()").count, 2)
  }
}
