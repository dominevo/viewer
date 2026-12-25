import XCTest

@testable import PushKitCore

/// A tap on the alarm's buttons from the finger to the answer (planning#1550), with the phone replaced by closures.
final class AlarmPanelTests: XCTestCase {
  private final class Phone {
    var canDraw = true
    var unlocked = true
    var clock: TimeInterval = 100
    /// In order: "hold", "send pk.0", "release".
    var steps: [String] = []
    var answers: [(ActionOutcome) -> Void] = []
    /// What waits for the main thread.
    var queued: [() -> Void] = []
    var said: [String?] = []
    var dropped: [String] = []

    lazy var panel = AlarmPanel(
      AlarmPanel.Ports(
        canDraw: { [unowned self] in canDraw }, unlocked: { [unowned self] in unlocked },
        hold: { [unowned self] in
          steps.append("hold")
          return { self.steps.append("release") }
        },
        send: { [unowned self] id, answer in
          steps.append("send \(id)")
          answers.append(answer)
        },
        deliver: { [unowned self] in queued.append($0) }, now: { [unowned self] in clock },
        changed: { [unowned self] in said.append($0) }, dropped: { [unowned self] in dropped.append($0) }))

    func settle() { clock += 1 }

    func tap(_ id: String) {
      settle()
      panel.tap(id)
    }

    func answer(_ outcome: ActionOutcome, to index: Int = 0) {
      answers[index](outcome)
      queued.forEach { $0() }
      queued = []
    }

    func phase(_ id: String) -> AlarmButtons.Phase? { panel.drawn?.phase(of: id) }
  }

  private func button(_ index: Int, _ role: AlarmMark.Role, code: String = "c", locked: Bool = false) -> ButtonRecord {
    ButtonRecord(
      identifier: "pk.\(index)",
      action: ActionModel(
        type: .rule, value: nil, title: role.rawValue, authenticationRequired: locked, ruleCode: "\(code)\(index)", alarm: AlarmMark(role: role)))
  }

  private func incident(locked: Bool = false) -> [ButtonRecord] { [button(0, .disarm, locked: locked), button(1, .bypassInput, locked: locked)] }

  // MARK: one tap, one answer

  func testATapHoldsTheProcessSendsOnceAndGivesTheTimeBack() {
    let phone = Phone()
    phone.panel.show(incident(), delivery: "a")
    phone.tap("pk.0")
    phone.tap("pk.0")
    XCTAssertEqual(phone.steps, ["hold", "send pk.0"])
    XCTAssertEqual(phone.phase("pk.0"), .sending)
    phone.answer(.completed)
    XCTAssertEqual(phone.steps, ["hold", "send pk.0", "release"])
    XCTAssertEqual(phone.phase("pk.0"), .sent)
  }

  func testTheButtonSaysTheAnswerItGot() {
    for (outcome, phase) in [
      (.completed, .sent), (.failed("network"), .unanswered), (.failed("http-500-failed"), .failed(.hubFailed)),
      (.failed("http-409-refused"), .failed(.refused)), (.failed("not-sent"), .failed(.notSent)),
    ] as [(ActionOutcome, AlarmButtons.Phase)] {
      let phone = Phone()
      phone.panel.show(incident(), delivery: "a")
      phone.tap("pk.0")
      phone.answer(outcome)
      XCTAssertEqual(phone.phase("pk.0"), phase, "\(outcome)")
      XCTAssertEqual(phone.said.count, 3, "shown, sending, answered")
      XCTAssertEqual(phone.said.last, AlarmText.status(of: incident()[0], phase: phase))
    }
  }

  func testAnAnswerWaitsForTheMainThreadAndFreesTheProcessWithoutThePanel() {
    var released = false
    var answer: ((ActionOutcome) -> Void)?
    var panel: AlarmPanel? = AlarmPanel(
      AlarmPanel.Ports(
        canDraw: { true }, unlocked: { true }, hold: { { released = true } }, send: { answer = $1 }, deliver: { $0() },
        now: { Date().timeIntervalSince1970 * 1_000 }, changed: { _ in }, dropped: { _ in }))
    panel?.show(incident(), delivery: "a")
    usleep(2_000)
    panel?.tap("pk.0")
    panel = nil
    answer?(.completed)
    XCTAssertTrue(released, "a notification closed after the tap still gives the time back")
  }

  // MARK: the next alarm notification, with the same identifiers

  func testALateAnswerDoesNotMarkTheButtonsThatReplacedItsOwn() {
    let phone = Phone()
    phone.panel.show([button(0, .arm)], delivery: "a")
    phone.tap("pk.0")
    phone.panel.show([button(0, .disarm)], delivery: "b")
    phone.answer(.completed)
    XCTAssertEqual(phone.phase("pk.0"), .idle, "the alarm was not disarmed")
    XCTAssertEqual(phone.steps, ["hold", "send pk.0", "release"])
    XCTAssertEqual(phone.dropped, ["answer-to-replaced-buttons"])
    phone.tap("pk.0")
    XCTAssertEqual(phone.steps.last, "send pk.0")
    phone.answer(.completed, to: 1)
    XCTAssertEqual(phone.phase("pk.0"), .sent)
  }

  /// iOS refreshes a request in place: the same buttons, so what became of them stays.
  func testTheSameDeliveryAgainKeepsWhatBecameOfItsButtons() {
    let phone = Phone()
    phone.panel.show(incident(), delivery: "a")
    phone.tap("pk.0")
    phone.panel.show(incident(), delivery: "a")
    phone.answer(.failed("http-500-failed"))
    XCTAssertEqual(phone.phase("pk.0"), .failed(.hubFailed))
    phone.panel.show(incident(), delivery: "b")
    XCTAssertEqual(phone.phase("pk.0"), .idle)
    phone.panel.show(incident(), delivery: nil)
    phone.tap("pk.0")
    phone.panel.show(incident(), delivery: nil)
    XCTAssertEqual(phone.phase("pk.0"), .idle, "without a delivery nothing says they are the same")
  }

  // MARK: inside, or in the system's list

  func testWhereTheButtonsAre() {
    let phone = Phone()
    phone.panel.show(incident(locked: true), delivery: "a")
    XCTAssertEqual(phone.panel.inside, ["pk.0", "pk.1"])
    phone.unlocked = false
    phone.panel.show(incident(locked: true), delivery: "b")
    XCTAssertEqual(phone.panel.inside, [])
    XCTAssertNil(phone.panel.drawn)
    phone.panel.show(incident(), delivery: "c")
    XCTAssertEqual(phone.panel.inside, ["pk.0", "pk.1"], "unflagged ones do not depend on the lock")
    phone.canDraw = false
    phone.panel.show(incident(), delivery: "d")
    XCTAssertEqual(phone.panel.inside, [], "nowhere to draw them")
    XCTAssertNil(phone.panel.drawn)
  }

  func testAPhoneLockedAfterTheNotificationOpened() {
    let phone = Phone()
    phone.panel.show(incident(locked: true), delivery: "a")
    phone.unlocked = false
    phone.tap("pk.0")
    XCTAssertEqual(phone.steps, [], "nothing is sent")
    XCTAssertEqual(phone.panel.inside, [], "back in the system's list")
    XCTAssertEqual(phone.panel.drawn?.movedToMenu, true, "and the notification says so")
    XCTAssertEqual(phone.said.last, AlarmText.movedToMenu())
  }

  // MARK: buttons that move under a finger

  func testATapRightAfterTheButtonsMovedDoesNothing() {
    let phone = Phone()
    phone.panel.show(incident(), delivery: "a")
    phone.settle()
    phone.panel.placed(top: 200, height: 130)
    phone.settle()
    for (top, height) in [(260.0, 130.0), (260, 148)] {
      phone.panel.placed(top: top, height: height)
      phone.clock += 0.3
      phone.panel.placed(top: top, height: height)
      phone.panel.tap("pk.0")
      XCTAssertEqual(phone.steps, [])
      phone.clock += 0.1
    }
    XCTAssertEqual(phone.dropped, ["buttons-moved", "buttons-moved"])
    phone.panel.tap("pk.0")
    XCTAssertEqual(phone.steps, ["hold", "send pk.0"], "the same place again is no move")
  }

  /// A status of two lines on Disarm pushes the button below it down, with the block where it was.
  func testATapRightAfterAStatusAppearedDoesNothing() {
    let phone = Phone()
    phone.panel.show(incident(), delivery: "a")
    phone.tap("pk.0")
    phone.answer(.failed("http-500-failed"))
    phone.clock += 0.2
    phone.panel.tap("pk.1")
    XCTAssertEqual(phone.steps.filter { $0.hasPrefix("send") }, ["send pk.0"])
    phone.clock += 0.2
    phone.panel.tap("pk.1")
    XCTAssertEqual(phone.steps.last, "send pk.1")
  }
}
