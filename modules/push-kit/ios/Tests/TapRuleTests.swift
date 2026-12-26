import XCTest

@testable import PushKitCore

/// planning#1618: a scroll of the opened notification must not press the button it started on.
final class TapRuleTests: XCTestCase {
  private func sample(_ x: Double, _ y: Double, content: Double = 60) -> TapRule.Sample {
    TapRule.Sample(finger: .init(x: x, y: y), content: .init(x: 16, y: content))
  }

  private func isTap(from start: TapRule.Sample, _ moves: [TapRule.Sample]) -> Bool {
    var rule = TapRule(start: start)
    moves.forEach { rule.move(to: $0) }
    return rule.isTap
  }

  func testAStillOrSlightlyRollingFingerIsATap() {
    XCTAssertTrue(isTap(from: sample(100, 300), []))
    XCTAssertTrue(isTap(from: sample(100, 300), [sample(100, 300), sample(103, 304), sample(104, 306)]))
    XCTAssertTrue(isTap(from: sample(100, 300), [sample(100, 300 + TapRule.fingerSlop)]))
  }

  /// What the phone does: the content follows the finger, which never leaves its place in the button.
  func testAScrollThatCarriesTheButtonAlongIsNoTap() {
    XCTAssertFalse(isTap(from: sample(100, 300), [sample(100, 280, content: 40), sample(100, 210, content: -30)]))
  }

  func testAFingerThatLeavesItsPlaceIsNoTapWhereNothingScrolls() {
    XCTAssertFalse(isTap(from: sample(100, 300), [sample(100, 309)]))
    XCTAssertFalse(isTap(from: sample(100, 300), [sample(91, 300)]))
  }

  func testContentThatMovesUnderAStillFingerIsNoTap() {
    XCTAssertFalse(isTap(from: sample(100, 300), [sample(100, 300, content: 57)]))
    XCTAssertTrue(isTap(from: sample(100, 300), [sample(100, 300, content: 60.7)]), "the rounding of a place on the screen")
  }

  /// iOS 18: the content's place never changes and the finger seems to stop where the scroll began, 10 points on.
  func testAScrollTheSystemDoesNotTellOfIsNoTap() {
    XCTAssertFalse(isTap(from: sample(187, 666, content: 0), [sample(187, 662, content: 0), sample(187, 656, content: 0)]))
  }

  func testAFingerThatComesBackHasStillScrolled() {
    XCTAssertFalse(isTap(from: sample(100, 300), [sample(100, 250, content: 10), sample(100, 300)]))
  }

  func testADroppedTouchStaysDropped() {
    var rule = TapRule(start: sample(100, 300))
    rule.drop()
    rule.move(to: sample(100, 300))
    XCTAssertFalse(rule.isTap)
  }

  // MARK: the extension (the drags themselves are `scripts/tap-check`)

  /// The code of a kit file on one line, without its comments.
  private func code(_ file: String) throws -> String {
    let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    return try String(contentsOf: root.appendingPathComponent(file), encoding: .utf8)
      .split(separator: "\n").filter { !$0.trimmingCharacters(in: .whitespaces).hasPrefix("//") }
      .joined(separator: " ").split(whereSeparator: \.isWhitespace).joined(separator: " ")
  }

  /// On the root view, every control below is covered, UIKit or SwiftUI, a new one included.
  func testTheGuardSitsAboveEveryControlOfTheNotification() throws {
    let controller = try code("ContentExtension/NotificationViewController.swift")
    XCTAssertTrue(controller.contains("view.addGestureRecognizer(tapGuard)"))
    XCTAssertTrue(controller.contains("view.addSubview(stack)"))
    let taps = try code("ContentExtension/TapGuard.swift")
    XCTAssertTrue(taps.contains("cancelsTouchesInView = true"))
    XCTAssertTrue(taps.contains("map(TapRule.init(start:))"))
  }

  /// A `UISwitch` held for a moment changes although its touch is then cancelled, so the row takes the touch instead.
  func testTheSwitchOfTheBoxRowLeavesItsTouchToTheRow() throws {
    XCTAssertTrue(try code("ContentExtension/ReviewLabelViews.swift").contains("toggle.isUserInteractionEnabled = false"))
  }

  func testAnotherObjectOrQuestionUnderTheFingerDropsTheTouch() throws {
    let controller = try code("ContentExtension/NotificationViewController.swift")
    XCTAssertTrue(controller.contains("review.onObjectChange = { [weak self] in self?.tapGuard.dropTouches() }"))
    XCTAssertTrue(controller.contains("askRead?.advance() self?.tapGuard.dropTouches()"))
    XCTAssertTrue(try code("ContentExtension/ReviewCoordinator.swift").contains("if moved { onObjectChange?() }"))
  }
}
