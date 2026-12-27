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
    for phase in [ReviewPhase.loading, .ready, .failed, .gone, .denied] { XCTAssertTrue(phase.hasTile) }
  }

  func testAnExpiredReviewIsGoneAndEveryOtherFailureCanBeAskedAgain() {
    XCTAssertEqual(ReviewPhase.after(.gone), .gone)
    XCTAssertFalse(ReviewPhase.gone.canRetry)
    for failure in [ReviewClient.LoadFailure.refused("no-access"), .rejected("x"), .unavailable("x")] {
      XCTAssertEqual(ReviewPhase.after(failure), .failed)
    }
    XCTAssertTrue(ReviewPhase.failed.canRetry)
    XCTAssertFalse(ReviewPhase.loading.canRetry, "one read at a time")
    XCTAssertFalse(ReviewPhase.ready.canRetry)
  }

  func testARefusedCredentialIsItsOwnOutcomeAndOffersNoRetry() {
    XCTAssertEqual(ReviewPhase.after(.unauthorized), .denied)
    XCTAssertFalse(ReviewPhase.denied.canRetry)
  }

  func testOnlyAReviewOnItsWayOrThereCanBeSelected() {
    XCTAssertTrue(ReviewPhase.loading.canBeSelected)
    XCTAssertTrue(ReviewPhase.ready.canBeSelected)
    for phase in [ReviewPhase.absent, .failed, .gone, .denied] { XCTAssertFalse(phase.canBeSelected) }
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
    XCTAssertEqual(cells[0].title, "Person 87%")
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
    XCTAssertNil(started.state.finishing(.credentialRefused).sendAction, "nor can anything with a refused credential")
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
    let same = ReviewAnswered(answerID: "wrong"), other = ReviewAnswered(answerID: "correct")
    XCTAssertTrue(after(.saved, .already(same)), "the same answer stands: a repeat after a lost reply")
    XCTAssertFalse(after(.saved, .already(other)), "somebody answered otherwise first: this one was not saved")
    XCTAssertFalse(after(.saved, .already(nil)), "nothing says that the answer standing is this one")
    XCTAssertFalse(after(.saved, .refused(text: nil)))
    XCTAssertFalse(after(.saved, nil), "the hub said nothing of the second one")
    for outcome in [ReviewSendOutcome.notSent, .refused, .unavailable, .credentialRefused] { XCTAssertFalse(started.finishing(outcome).fullySaved) }
  }

  func testAnAnswerSomebodyElseGaveFirstIsReadableAndLeavesNothingThatCannotSucceed() throws {
    let started = try XCTUnwrap(state().choosing("wrong").selecting("b1").choosing("correct").beginningSend()).state
    let after = started.finishing(
      .results([
        ReviewResultEntry(boxID: "b1", result: .saved), ReviewResultEntry(boxID: "b2", result: .already(ReviewAnswered(answerID: "correct"))),
      ]))
    XCTAssertEqual(
      after.cells(preferredLanguages: ["en"]).map(\.detail),
      [ReviewCell.Detail(text: "Saved", tone: .settled), ReviewCell.Detail(text: "Already answered: Correct", tone: .settled)])
    XCTAssertNil(after.sendAction)
    XCTAssertNil(after.beginningSend())
    XCTAssertEqual(after.selecting("b2").choosing("wrong"), after.selecting("b2"))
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
  private let held = ReviewPanelLayout.reservedHeight(rowHeight: 64, tapHeight: 44, headingHeight: 16, tileHeight: 60)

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
      XCTAssertLessThanOrEqual(frame.y + frame.height, placed.height - PanelMargins.belowLastRow + 0.001)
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

  func testTheStripTheCellsTheAnswersAndSendShareTheirEdges() {
    XCTAssertEqual(MediaStripMetrics.contentWidth(tiles: 1) - MediaStripMetrics.tileWidth, 2 * PanelMargins.side, "the strip's own")
    let chip = ReviewPanelLayout.Size(width: 900, height: 44)
    for count in [1, 2] {
      let placed = ReviewPanelLayout.place(
        [.cells(heights: Array(repeating: 40, count: count), minimum: 64), .chips([chip]), .line(height: 44)], width: width)
      for block in placed.frames + [grid(2), [ReviewPanelLayout.reservedFrame(width: width, height: held)]] {
        XCTAssertEqual(block.first?.x, PanelMargins.side)
        XCTAssertEqual(block.last.map { $0.x + $0.width } ?? 0, width - PanelMargins.side, accuracy: 0.001)
      }
    }
  }

  func testTheLineUnderTheDevicesKeepsTheSameMarginUnderIt() {
    for count in [0, 3] {
      let grid = ControlGrid.height(count: count, width: 390)
      let top = ControlGrid.messageTop(gridHeight: grid)
      let whole = grid + ControlGrid.messageHeight(shown: true, hasCells: count > 0)
      XCTAssertEqual(whole - top - ControlGrid.messageLineHeight, PanelMargins.belowLastRow, accuracy: 0.001)
      XCTAssertEqual(top - max(0, grid - PanelMargins.belowLastRow), PanelMargins.top, accuracy: 0.001)
    }
  }

  /// What is left under the last row on the card, the sizing's own room included.
  func testUnderBothPanelsThereIsTheSideMargin() {
    func room(_ height: Double, _ last: ReviewRect) -> Double {
      ContentSizing.totalHeight(states: [.loaded(height)], waited: 0) - (last.y + last.height)
    }
    for count in [1, 2, 3] {
      let rows = Array(repeating: 64.0, count: (count + 1) / 2)
      let cells = ControlGrid.cellFrames(rowHeights: rows, count: count, width: width)
      XCTAssertEqual(room(ControlGrid.height(rowHeights: rows), cells[count - 1]), PanelMargins.side, accuracy: 0.001)
      XCTAssertEqual(ControlGrid.height(rowHeights: rows), ControlGrid.height(count: count, width: width))
    }
    let review = ReviewPanelLayout.place([.cells(heights: [40, 40], minimum: 64), .line(height: 44)], width: width)
    XCTAssertEqual(room(review.height, review.frames[1][0]), PanelMargins.side, accuracy: 0.001)
    XCTAssertEqual(room(held, ReviewPanelLayout.reservedFrame(width: width, height: held)), PanelMargins.side, accuracy: 0.001)
  }

  func testTheSpaceHeldWhileLoadingIsThatOfAUsualPanel() {
    let usual = ReviewPanelLayout.place(
      [
        .cells(heights: [40, 40], minimum: 64), .heading(height: 16), .tiles(heights: Array(repeating: 60, count: 8), minimum: 60, columns: 4),
        .line(height: 44), .line(height: 44),
      ], width: width)
    XCTAssertEqual(held, usual.height)
    let block = ReviewPanelLayout.reservedFrame(width: width, height: held)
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

  func testNoViewBringsAnEdgeOfItsOwn() throws {
    for file in ["ContentExtension/MediaStrip.swift", "ContentExtension/Header.swift"] {
      let code = try code(file)
      XCTAssertTrue(code.contains("left: CGFloat(PanelMargins.side)") && code.contains("right: CGFloat(PanelMargins.side)"), file)
    }
    XCTAssertTrue(try code("ContentExtension/ControlGridView.swift").contains("ControlGrid.blockFrame("))
    XCTAssertTrue(try code("ContentExtension/ControlGridView.swift").contains("x: CGFloat(PanelMargins.side), y: top"))
    XCTAssertTrue(try code(controller).contains("controlsPlaceholder = GridPlaceholderView()"))
  }

  /// The pane follows `paneChange` and nothing else, and a review that starts without a credential says so in the log.
  func testTheControllerTakesThePaneChangeAndTheSkippedStartFromOnePlace() throws {
    let code = try code(controller)
    let moved = try XCTUnwrap(code.components(separatedBy: "private func reviewMoved(").last?.components(separatedBy: "private func ").first)
    XCTAssertTrue(moved.contains("session.model.paneChange(on: phase, selected: session.selectedID)"))
    XCTAssertEqual(moved.components(separatedBy: "choose(").count, 2)
    XCTAssertTrue(moved.contains("case .select(let target): choose(target)"))
    XCTAssertTrue(code.contains("if let path = reviewPath { review?.start("), "whatever the phase: the start says why it is skipped")
  }

  /// A button of the list and the panel's Send end the notification through one function, by the same rule.
  func testAFullSaveClosesTheNotificationWhereAButtonDoes() throws {
    let code = try code(controller)
    XCTAssertTrue(code.contains("review.onFullySaved = { [weak self] in self?.reviewDone() }"))
    let done = try XCTUnwrap(code.components(separatedBy: "private func reviewDone() {").last?.components(separatedBy: "\n  }").first)
    let removed = try XCTUnwrap(done.range(of: "removeDeliveredNotifications(withIdentifiers: [id])"), "nothing is left to do with it")
    let closed = try XCTUnwrap(done.range(of: "end(.close)"))
    XCTAssertTrue(removed.lowerBound < closed.lowerBound, "iOS may stop the extension as soon as it closes")
    XCTAssertEqual(code.components(separatedBy: "removeDeliveredNotifications").count, 2, "no other end takes it off the list")
    XCTAssertTrue(code.contains("self.end(outcome.tapEnd, answering: completion)"))
    XCTAssertEqual(code.components(separatedBy: "dismissNotificationContentExtension()").count, 2)
  }

  func testALateAnswerOfAnotherNotificationIsDroppedBeforeItCanCloseThisOne() throws {
    let code = try code("ContentExtension/ReviewCoordinator.swift")
    let send = try XCTUnwrap(code.range(of: "ReviewClient.submit("))
    let rest = code[send.upperBound...]
    let guarded = try XCTUnwrap(rest.range(of: "self.generation.isCurrent(token)"))
    let close = try XCTUnwrap(rest.range(of: "if finished.nothingLeft { self.onFullySaved?() }"))
    XCTAssertLessThan(guarded.lowerBound, close.lowerBound)
    XCTAssertEqual(code.components(separatedBy: "onFullySaved?()").count, 2)
  }
}
