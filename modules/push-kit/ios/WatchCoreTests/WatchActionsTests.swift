import CoreText
import XCTest

@testable import PushKitCore
@testable import WatchCore

/// planning#1635: the rule's own buttons on the watch, and the two columns they stand in.
@MainActor
final class WatchActionsTests: XCTestCase {
  private let delivery = "dlv_AbCdEfGhIjKlMnOpQrStUv"

  private func rule(_ id: String, icon: String? = nil, locked: Bool = false, destructive: Bool = false) -> [String: Any] {
    var raw: [String: Any] = [
      "id": id, "type": "RULE", "title": "Title \(id)", "rule": "code-\(id)", "authenticationRequired": locked, "destructive": destructive,
    ]
    raw["icon"] = icon
    return raw
  }
  private func mute(_ id: String, _ minutes: Int) -> [String: Any] {
    ["id": id, "type": "SNOOZE", "title": "Mute \(minutes)", "typed": true, "minutes": minutes]
  }
  private let alarm: [String: Any] = ["id": "arm", "type": "RULE", "title": "Arm", "rule": "code-arm", "alarm": ["do": "arm", "mode": "home"]]
  private var door: [String: Any] { rule("door", icon: "open", locked: true) }
  private var light: [String: Any] { rule("light", icon: "light") }

  private func info(_ buttons: [[String: Any]], delivery: String? = nil) -> [AnyHashable: Any] {
    [
      "n": delivery ?? self.delivery, PushKitUserInfo.buttons: buttons, PushKitUserInfo.hub: "https://hub.example.test",
      PushKitUserInfo.capability: "AbC",
    ]
  }
  private func records(_ buttons: [[String: Any]]) -> [ButtonRecord] { ButtonRecord.decode(userInfo: info(buttons)) }

  // MARK: which the watch may send

  func testTheWatchSendsARulesButtonOnlyToTheHubThePushNames() {
    func ids(_ buttons: [[String: Any]], hub: String? = "hub-1", delivery: String? = nil, unlocked: Bool = true) -> [String] {
      WatchNotificationOpen.rules(userInfo: info(buttons, delivery: delivery), hub: hub, unlocked: { unlocked }).map(\.identifier)
    }
    XCTAssertEqual(ids([door, light, alarm, mute("m", 30)]), ["door", "light"], "the alarm's are drawn elsewhere")
    XCTAssertEqual(ids([door, light], hub: nil), [])
    XCTAssertEqual(ids([door, light], delivery: "an-internal-id"), [])
    XCTAssertEqual(ids([door, light], unlocked: false), ["light"])
    var broken = light
    broken["rule"] = nil
    XCTAssertEqual(ids([door, broken]), ["door"])
  }

  func testTheLockIsAskedOnceAndOnlyWhenAButtonNeedsIt() {
    var asked = 0
    func ask(_ buttons: [[String: Any]]) {
      _ = WatchNotificationOpen.rules(userInfo: info(buttons), hub: "h") { asked += 1; return true }
    }
    ask([light])
    XCTAssertEqual(asked, 0)
    ask([door, rule("gate", locked: true)])
    XCTAssertEqual(asked, 1)
  }

  private func plan(
    _ given: [String], _ buttons: [[String: Any]], previous: WatchLongLookButtons? = nil, missed: Bool = false, hub: String? = "hub-1",
    unlocked: Bool = true
  ) -> WatchLongLookButtons {
    let userInfo = info(buttons)
    return WatchLongLookButtons.plan(
      given: given, previous: previous, request: "r1", userInfo: userInfo, missed: missed,
      alarm: { AlarmButtons.onWatch(userInfo: userInfo, hub: hub, unlocked: { unlocked }) },
      rules: { WatchNotificationOpen.rules(userInfo: userInfo, hub: hub, unlocked: { unlocked }) })
  }

  func testEveryButtonIsInTheBodyOrInTheSystemsListAndNeverInBoth() {
    let open: [String: Any] = ["id": "open", "type": "OPEN_NOTIFICATION", "title": "Open", "typed": true]
    let buttons = [door, light, alarm, mute("m1", 30), mute("m2", 60), open]
    let given = ["door", "light", "arm", MuteGroup.openId, "open"]
    for hub in ["hub-1", nil] {
      for unlocked in [true, false] {
        let plan = plan(given, buttons, hub: hub, unlocked: unlocked)
        let body = plan.body.map(\.identifier) + (plan.alarm?.inside ?? [])
        XCTAssertEqual(Set(body).count, body.count)
        XCTAssertTrue(Set(body).isDisjoint(with: plan.shown))
        XCTAssertEqual(Set(body).union(plan.shown), ["door", "light", "arm", "m1", "m2", "open"], "hub \(hub ?? "none") unlocked \(unlocked)")
      }
    }
    XCTAssertEqual(plan(given, buttons).shown, ["open"])
    XCTAssertEqual(plan(given, buttons, unlocked: false).shown, ["door", "open"], "the system asks for the unlock")
  }

  func testNoButtonIsDroppedHoweverManyThereAre() {
    let many = (1...9).map { rule("r\($0)") }
    XCTAssertEqual(plan(["r1", "r2", "r3", "r4"], many).body.count, 9)
  }

  func testAMissedNotificationDropsTheRulesButtonsAsBefore() {
    let missed = plan(["door", "light", "m1", "m2"], [door, light, mute("m1", 30), mute("m2", 60)], missed: true)
    XCTAssertTrue(missed.actions.isEmpty && missed.shown.isEmpty)
    XCTAssertEqual(missed.durations.map(\.identifier), ["m1", "m2"])
  }

  func testASecondDeliveryKeepsThePlacesWhateverTheLockSaysThen() {
    let first = plan(["door", "light"], [door, light])
    XCTAssertEqual(plan(first.shown, [door, light], previous: first, unlocked: false), first)
    let locked = plan(["door", "light"], [door, light], unlocked: false)
    XCTAssertEqual(plan(locked.shown, [door, light], previous: locked, unlocked: true), locked)
  }

  func testThePageOffersARulesButtonAndCountsTheOthers() {
    let webhook: [String: Any] = ["id": "w", "type": "WEBHOOK", "title": "W", "value": "x"]
    var locked = mute("m", 30)
    locked["authenticationRequired"] = true
    func split(_ rules: Set<String>, missed: Bool = false, proves: Bool = true) -> [String] {
      let split = WatchNotificationOpen.split(
        records([door, light, webhook, locked]), missed: missed, hasAccess: true, rules: rules, proves: proves)
      return split.run.map(\.identifier) + ["+\(split.leftToPhone)"]
    }
    XCTAssertEqual(split(["door", "light"]), ["door", "light", "m", "+1"])
    XCTAssertEqual(split(["light"], proves: false), ["light", "+3"])
    XCTAssertEqual(split([], missed: true), split(["door", "light"], missed: true), "a missed one keeps its rules")
  }

  func testTheIconReachesTheWatchAndEveryOneHasADrawing() throws {
    let payload = try PushPayload.parse(
      userInfo: ["n": delivery, "bdy": "x", "act": [["t": "RULE", "c": "a", "title": "Open the door", "icon": "open"]]]) { _ in Data() }
    let built = ActionCategoryBuilder.userInfoValue(for: [ButtonDescriptor(identifier: "pk.0", action: try XCTUnwrap(payload.actions.first))])
    XCTAssertEqual(ButtonRecord(raw: try XCTUnwrap(built.first))?.action.icon, "open")
    XCTAssertEqual(Set(WatchNotificationOpen.ruleGlyphs.keys), Set(ActionIcons.ruleSymbols.keys))
    for key in WatchNotificationOpen.ruleGlyphs.values { XCTAssertNotNil(CatalogIcons.paths[key], key) }
    XCTAssertEqual(WatchNotificationOpen.glyph(of: ActionModel(type: .rule, value: nil, title: "x")), "pointer")
  }

  // MARK: a tap

  func testWhatIsAskedAboutFirst() {
    func asks(_ button: [String: Any]) -> Bool { WatchNotificationOpen.isConfirmed(records([button])[0].action) }
    XCTAssertTrue(asks(rule("a")), "no icon: an automation's button, or an older phone build")
    XCTAssertTrue(asks(rule("a", icon: "an-icon-of-tomorrow")))
    for icon in Set(ActionIcons.ruleSymbols.keys).subtracting(WatchNotificationOpen.harmlessIcons) { XCTAssertTrue(asks(rule("a", icon: icon)), icon) }
    for icon in ["open", "close", "lock", "unlock", "arm", "disarm", "alert"] { XCTAssertTrue(asks(rule("a", icon: icon)), icon) }
    XCTAssertTrue(asks(["id": "b", "type": "BACKGROUND_CALL", "title": "B", "value": "POST::https://hub.example.test/x"]))
    XCTAssertTrue(asks(rule("a", locked: true)))
    XCTAssertTrue(asks(rule("a", icon: "light", locked: true)))
    XCTAssertTrue(asks(rule("a", icon: "light", destructive: true)))
    for icon in ["light", "view", "play", "acknowledge", "dismiss", "silence", "snooze", "camera"] {
      XCTAssertFalse(asks(rule("a", icon: icon)), icon)
      XCTAssertNotNil(ActionIcons.ruleSymbols[icon], "a name of the hub's vocabulary")
    }
    XCTAssertFalse(asks(mute("m", 30)))
  }

  @MainActor
  private final class Stage {
    var proofs: [CheckedContinuation<WatchProof, Never>] = []
    var sent: [String] = []
    var said: [String] = []
    var answers: [CheckedContinuation<ActionOutcome, Never>] = []
    lazy var actions = WatchActions(
      prove: { [unowned self] in await withCheckedContinuation { self.proofs.append($0) } }, announce: { [unowned self] in said.append($0) })

    func send(_ record: ButtonRecord) async -> ActionOutcome {
      sent.append(record.identifier)
      return await withCheckedContinuation { answers.append($0) }
    }
    func settle() async { for _ in 0..<20 { await Task.yield() } }
    func proven(_ value: WatchProof) async {
      await settle()
      guard !proofs.isEmpty else { return XCTFail("no proof of the unlock was asked for") }
      proofs.removeFirst().resume(returning: value)
      await settle()
    }
    func answer(_ outcome: ActionOutcome) async {
      await settle()
      guard !answers.isEmpty else { return XCTFail("nothing was sent, so there is nothing to answer") }
      answers.removeFirst().resume(returning: outcome)
      await settle()
    }
  }

  private func stage(_ buttons: [[String: Any]]) -> Stage {
    let stage = Stage()
    stage.actions.load(records(buttons), key: "k", send: stage.send)
    return stage
  }

  func testAPlainRulesButtonIsSentAtOneTapAndOnce() async {
    let stage = stage([light])
    stage.actions.tap("light")
    stage.actions.tap("light")
    XCTAssertEqual(stage.actions.runs.phase(of: "light"), .sending)
    await stage.answer(.completed)
    XCTAssertEqual(stage.actions.runs.phase(of: "light"), .sent)
    XCTAssertFalse(stage.actions.isPressable("light"), "its code runs once")
    stage.actions.tap("light")
    await stage.settle()
    XCTAssertEqual(stage.sent, ["light"])
    XCTAssertTrue(stage.proofs.isEmpty)
    XCTAssertEqual(stage.said.count, 2)
  }

  func testOnlyACodeTheHubNeverSawCanBePressedAgain() async {
    for (outcome, again) in [
      (ActionOutcome.failed("network"), true), (.failed(ActionExecutor.notSentReason), true), (.failed("http-502"), true),
      (.failed("http-409-already-used"), false), (.failed("gone"), false), (.failed("http-500"), false),
    ] {
      let stage = stage([light])
      stage.actions.tap("light")
      await stage.answer(outcome)
      XCTAssertEqual(stage.actions.isPressable("light"), again, "\(outcome)")
    }
    // The notification's own capability is not spent by a refusal.
    let mute = stage([mute("m", 30)])
    mute.actions.tap("m")
    await mute.answer(.failed("http-500"))
    XCTAssertTrue(mute.actions.isPressable("m"))
  }

  func testTheDoorIsConfirmedThenProvenThenSent() async {
    let stage = stage([door])
    stage.actions.tap("door")
    XCTAssertEqual(stage.actions.confirming?.identifier, "door")
    XCTAssertFalse(stage.actions.closes(held: false))
    stage.actions.confirm()
    await stage.settle()
    XCTAssertTrue(stage.sent.isEmpty, "not before the proof")
    XCTAssertTrue(stage.actions.isAsking)
    XCTAssertFalse(stage.actions.isPressable("door"))
    await stage.proven(.proven)
    XCTAssertEqual(stage.sent, ["door"])
    await stage.answer(.completed)
    XCTAssertEqual(stage.actions.runs.phase(of: "door"), .sent)
  }

  func testWithoutTheProofNothingIsSentAndTheLockIsSaid() async {
    let stage = stage([door])
    for (proof, stopped) in [(WatchProof.cancelled, nil), (.locked, "door")] as [(WatchProof, String?)] {
      stage.actions.tap("door")
      stage.actions.confirm()
      await stage.proven(proof)
      XCTAssertEqual(stage.actions.stoppedByLock, stopped)
      XCTAssertTrue(stage.actions.isPressable("door"))
    }
    XCTAssertTrue(stage.sent.isEmpty)
    XCTAssertEqual(stage.said, [WatchAlarmText.locked()])
  }

  func testAButtonThatSaysNothingOfItselfIsConfirmedAndNeedsNoProof() async {
    let stage = stage([rule("gate")])
    stage.actions.tap("gate")
    XCTAssertEqual(stage.actions.confirming?.identifier, "gate")
    stage.actions.cancel()
    XCTAssertNil(stage.actions.confirming)
    stage.actions.tap("gate")
    stage.actions.confirm()
    await stage.answer(.completed)
    XCTAssertEqual(stage.sent, ["gate"])
    XCTAssertTrue(stage.proofs.isEmpty)
  }

  func testAnAnswerForTheNotificationBeforeTouchesNothing() async {
    let stage = stage([light, door])
    stage.actions.tap("light")
    await stage.settle()
    stage.actions.tap("door")
    stage.actions.confirm()
    await stage.settle()
    stage.actions.load(records([light, door]), key: "another", send: stage.send)
    await stage.answer(.completed)
    await stage.proven(.proven)
    XCTAssertEqual(stage.actions.runs, WatchNotificationRuns())
    XCTAssertEqual(stage.sent, ["light"])
  }

  func testTheSameNotificationKeepsItsStateUnlessAButtonChanged() async {
    let stage = stage([light, mute("m1", 30), mute("m2", 60)])
    stage.actions.showMuteDurations(true)
    stage.actions.tap("light")
    await stage.answer(.completed)
    stage.actions.load(records([light, mute("m1", 30), mute("m2", 60)]), key: "k", send: stage.send)
    XCTAssertEqual(stage.actions.runs.phase(of: "light"), .sent)
    XCTAssertTrue(stage.actions.isChoosingMute)
    var fresh = light
    fresh["rule"] = "another-code"
    stage.actions.load(records([fresh]), key: "k", send: stage.send)
    XCTAssertEqual(stage.actions.runs.phase(of: "light"), .idle)
    XCTAssertFalse(stage.actions.isChoosingMute)
  }

  func testEachButtonTakesItsOwnWay() async {
    var ways: [String] = []
    let send = WatchNotificationRuns.sender(
      rule: { ways.append("rule \($0.identifier)"); return .completed }, other: { ways.append("own \($0.identifier)"); return .completed })
    for button in records([light, mute("m", 30)]) { _ = await send(button) }
    XCTAssertEqual(ways, ["rule light", "own m"])
  }

  func testTheWordsAreNotTheAlarms() {
    let button = records([light])[0]
    func reason(_ phase: WatchNotificationRuns.Phase) -> String? { WatchActionText.reason(of: button, phase: phase, preferredLanguages: ["en"]) }
    XCTAssertNil(reason(.idle))
    XCTAssertNil(reason(.sending))
    XCTAssertNil(reason(.sent), "the button says Sent")
    for failure in [AlarmButtons.Failure.refused, .used, .expired, .notAllowed, .hubFailed, .notSent] {
      XCTAssertEqual(reason(.failed(failure))?.lowercased().contains("alarm"), false, "\(failure)")
    }
    XCTAssertNotNil(reason(.unanswered))
  }

  // MARK: the grid

  func testTheOrderIsActionsThenMuteThenReview() {
    let buttons = records([mute("m1", 30), light, mute("m2", 60), door])
    XCTAssertEqual(WatchActionGrid.actions(buttons).map(\.id), ["light", "door"])
    XCTAssertEqual(WatchActionGrid.second(buttons, choosing: false, review: true), [.mute, .review])
    XCTAssertEqual(WatchActionGrid.second(buttons, choosing: true, review: true).map(\.id), ["m1", "m2", MuteGroup.backId])
    XCTAssertEqual(WatchActionGrid.second([], choosing: false, review: true), [.review])
  }

  func testTheAccentIsTheRulesFirstButton() {
    let delete: [String: Any] = ["id": "d", "type": "DELETE", "title": "Delete", "typed": true, "destructive": true]
    XCTAssertEqual(WatchActionGrid.accented(records([mute("m", 30), delete, light, door])), "light")
    XCTAssertNil(WatchActionGrid.accented(records([rule("x", destructive: true), light])))
    XCTAssertNil(WatchActionGrid.accented(records([mute("m", 30)])))
  }

  func testOnlyTwoNeighboursThatFitShareARow() {
    func rows(_ items: [String], paired: Bool = true) -> [[String]] { WatchActionGrid.rows(items, paired: paired) { !$0.hasPrefix("long") } }
    XCTAssertEqual(rows(["a", "b", "c", "d"]), [["a", "b"], ["c", "d"]])
    XCTAssertEqual(rows(["a", "b", "c"]), [["a", "b"], ["c"]])
    XCTAssertEqual(rows(["a", "long", "b", "c"]), [["a"], ["long"], ["b", "c"]])
    XCTAssertEqual(rows(["long", "a"]), [["long"], ["a"]])
    XCTAssertEqual(rows(["a", "b"], paired: false), [["a"], ["b"]])
    XCTAssertEqual(rows([]), [])
  }

  func testANameFitsOnTwoLinesWithNoWordBroken() {
    let font = CTFontCreateUIFontForLanguage(.system, 13, nil)!
    func fits(_ title: String) -> Bool { WatchActionGrid.fits(title, width: 64, font: font) }
    XCTAssertTrue(fits("Open door"))
    XCTAssertTrue(fits("Turn on light"))
    XCTAssertFalse(fits("Turn on all of the garden lights"))
    XCTAssertFalse(fits("Entertainment"), "one word wider than the button, that two lines could hold broken")
    XCTAssertTrue(fits(""))
  }
}
