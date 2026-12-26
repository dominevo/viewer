import XCTest

@testable import PushKitCore
@testable import WatchCore

/// planning#1550: the alarm's own buttons on the watch.
@MainActor
final class WatchAlarmTests: XCTestCase {
  private let delivery = "dlv_AbCdEfGhIjKlMnOpQrStUv"

  private func raw(_ id: String, _ role: String, mode: String? = nil, device: String? = nil, locked: Bool = false, current: String? = nil) -> [String: Any] {
    var mark: [String: Any] = ["do": role]
    mark["mode"] = mode
    mark["device"] = device
    mark["current"] = current
    return ["id": id, "type": "RULE", "title": "Title \(id)", "rule": "code-\(id)", "alarm": mark, "authenticationRequired": locked]
  }

  private var armed: [[String: Any]] {
    [raw("disarm", "disarm", locked: true, current: "away"), raw("home", "arm", mode: "home"), raw("night", "arm", mode: "night", locked: true)]
  }

  private func info(_ buttons: [[String: Any]], delivery: String? = nil) -> [AnyHashable: Any] {
    ["n": delivery ?? self.delivery, PushKitUserInfo.buttons: buttons]
  }

  private func drawn(_ userInfo: [AnyHashable: Any], hub: String? = "hub-1", unlocked: Bool = true) -> AlarmButtons? {
    AlarmButtons.onWatch(userInfo: userInfo, hub: hub, unlocked: { unlocked })
  }

  // MARK: which buttons the body draws

  func testTheBodyDrawsOnlyWhatTheWatchCanSendToTheNotificationsOwnHub() {
    XCTAssertEqual(drawn(info(armed))?.inside, ["disarm", "home", "night"])
    XCTAssertNil(drawn(info(armed), hub: nil))
    XCTAssertNil(drawn(info(armed, delivery: "an-internal-id")))
    var broken = armed
    broken[1]["rule"] = nil
    XCTAssertEqual(drawn(info(broken))?.inside, ["disarm", "night"])
  }

  func testWithoutTheProofOnlyTheButtonsThatNeedNoneAreDrawn() {
    XCTAssertEqual(drawn(info(armed), unlocked: false)?.inside, ["home"])
    XCTAssertNil(drawn(info([armed[0]]), unlocked: false))
  }

  func testAOneUseCodeNeedsTheVeryAddressThePushNames() {
    func record(_ id: String) -> WatchPairingRecord {
      WatchPairingRecord(
        deviceId: 1, hubId: id, hubName: id, hubBase: "https://\(id).example.test", mediaBase: WatchMediaBase(public: nil, local: nil),
        credential: WatchCredential(token: "t", expiresAt: 0, refreshAfter: 0), phoneKey: id)
    }
    let slot = PushSlot.hub(key: "one").id
    var book = WatchPairingBook()
    book.add(record("one"))
    XCTAssertEqual(book.hubId(namedBy: "https://one.example.test", slot: slot), "one")
    // `target` takes a lone hub for any address; a code must not go there.
    XCTAssertEqual(book.target(forBase: "https://other.example.test"), .active)
    XCTAssertNil(book.hubId(namedBy: "https://other.example.test", slot: slot))
    XCTAssertNil(book.hubId(namedBy: nil, slot: slot))
  }

  func testTheOrder() throws {
    let live = try XCTUnwrap(drawn(info(armed + [raw("out", "bypass-input", device: "Door")])))
    XCTAssertTrue(live.watchOrder.first.isEmpty)
    XCTAssertEqual(live.watchOrder.last.map(\.identifier), ["disarm", "out"])
    let refused = try XCTUnwrap(
      drawn(info([raw("out", "bypass-input", device: "Door", current: "disarmed"), raw("anyway", "arm-anyway"), raw("home", "arm", mode: "home")])))
    XCTAssertEqual(refused.watchOrder.first.map(\.identifier), ["out", "anyway"])
    XCTAssertTrue(refused.watchOrder.last.isEmpty)
  }

  // MARK: the system's list

  private let given = ["disarm", "home", "night", "other"]

  private func plan(
    _ given: [String], _ userInfo: [AnyHashable: Any], previous: WatchLongLookButtons? = nil, missed: Bool = false, unlocked: Bool = true
  ) -> WatchLongLookButtons {
    WatchLongLookButtons.plan(given: given, previous: previous, request: "r1", userInfo: userInfo, missed: missed) {
      self.drawn(userInfo, unlocked: unlocked)
    }
  }

  func testEveryButtonIsInTheListOrInTheBodyAndNeverInBoth() {
    for missed in [false, true] {
      for unlocked in [false, true] {
        let plan = plan(given, info(armed), missed: missed, unlocked: unlocked)
        let inside = plan.alarm?.inside ?? []
        XCTAssertTrue(inside.isDisjoint(with: plan.shown))
        XCTAssertEqual(inside.union(plan.shown), Set(given), "missed \(missed) unlocked \(unlocked)")
      }
    }
  }

  func testASecondDeliveryKeepsThePlacesWhateverTheLockSaysThen() {
    let first = plan(given, info(armed))
    XCTAssertEqual(first.shown, ["other"])
    let again = plan(first.shown, info(armed), previous: first, unlocked: false)
    XCTAssertEqual(again, first)
    // The same request with another delivery is another notification.
    let next = plan(given, info(armed, delivery: "dlv_ZbCdEfGhIjKlMnOpQrStUv"), previous: first, unlocked: false)
    XCTAssertEqual(next.alarm?.inside, ["home"])
    XCTAssertNotEqual(next.key, first.key)
  }

  func testTheSameDeliveryWithOtherCodesOrButtonsIsDrawnAnew() {
    let first = plan(given, info(armed))
    var fresh = armed
    fresh[0]["rule"] = "another-code"
    let codes = plan(first.shown, info(fresh), previous: first)
    XCTAssertEqual(codes.alarm?.record("disarm")?.action.ruleCode, "another-code")
    XCTAssertEqual(codes.shown, ["other"])
    XCTAssertTrue(codes.replaces(first))
    // The lock is asked again, and a button it stops goes back to the system.
    XCTAssertEqual(plan(first.shown, info(fresh), previous: first, unlocked: false).shown, ["disarm", "night", "other"])
    let fewer = plan(first.shown, info([armed[1]]), previous: first)
    XCTAssertEqual(fewer.alarm?.inside, ["home"])
    XCTAssertEqual(fewer.all, ["home", "other"], "a button that is gone does not come back")
  }

  func testTheControllerStartsOverOnlyForAnotherNotification() {
    let first = plan(given, info(armed))
    XCTAssertFalse(first.replaces(nil))
    XCTAssertFalse(plan(first.shown, info(armed), previous: first).replaces(first))
    XCTAssertTrue(plan(given, info(armed, delivery: "dlv_ZbCdEfGhIjKlMnOpQrStUv"), previous: first).replaces(first))
    XCTAssertTrue(plan(given, info([]), previous: first).replaces(first))
  }

  func testThePageOffersAButtonDrawnAboveNoSecondTime() {
    let rule: [String: Any] = ["id": "gate", "type": "RULE", "title": "Gate", "rule": "g"]
    let records = ButtonRecord.decode(userInfo: info(armed + [rule]))
    let left = WatchNotificationOpen.split(records, missed: false, hasAccess: false, drawn: ["disarm", "home", "night"])
    let all = WatchNotificationOpen.split(records, missed: false, hasAccess: false)
    XCTAssertEqual(all.run.count + all.leftToPhone, 4)
    XCTAssertEqual(left.run.count + left.leftToPhone, 1)
  }

  /// A rule button that is not the alarm's still goes with a missed notification.
  func testAMissedNotificationKeepsTheAlarmsButtonsOnly() {
    let answer: [String: Any] = ["id": "answer", "type": "RULE", "title": "Answer", "rule": "a"]
    XCTAssertEqual(WatchLongLook.droppedActionIdentifiers(userInfo: info(armed + [answer]), missed: true), ["answer"])
  }

  // MARK: a tap

  /// One notification on screen; `prove` and `send` are answered by the test.
  @MainActor
  private final class Stage {
    var proofs: [CheckedContinuation<WatchProof, Never>] = []
    var sent: [String] = []
    var said: [String] = []
    var answers: [CheckedContinuation<ActionOutcome, Never>] = []
    lazy var alarm = WatchAlarm(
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

  private func stage(_ buttons: [[String: Any]]? = nil, key: String = "k") -> Stage {
    let stage = Stage()
    stage.alarm.load(drawn(info(buttons ?? armed)), key: key, missed: false, send: stage.send)
    return stage
  }

  func testAButtonThatNeedsNoUnlockActsAtOneTap() async {
    let stage = stage()
    stage.alarm.tap("home")
    XCTAssertNil(stage.alarm.confirming)
    XCTAssertEqual(stage.alarm.buttons?.phase(of: "home"), .sending)
    XCTAssertTrue(stage.alarm.isBusy)
    stage.alarm.tap("home")
    await stage.answer(.completed)
    XCTAssertEqual(stage.sent, ["home"], "once")
    XCTAssertEqual(stage.alarm.buttons?.phase(of: "home"), .sent)
    XCTAssertEqual(stage.alarm.buttons?.isCurrentOutdated, true)
    XCTAssertFalse(stage.alarm.isBusy)
    XCTAssertTrue(stage.proofs.isEmpty)
  }

  func testAButtonThatNeedsTheUnlockIsConfirmedThenProvenThenSent() async {
    let stage = stage()
    stage.alarm.tap("disarm")
    await stage.settle()
    XCTAssertEqual(stage.alarm.confirming?.identifier, "disarm")
    XCTAssertTrue(stage.sent.isEmpty && stage.proofs.isEmpty, "nothing before the confirmation")
    stage.alarm.confirm()
    await stage.settle()
    XCTAssertTrue(stage.sent.isEmpty, "nothing before the proof")
    XCTAssertFalse(stage.alarm.isPressable("home"))
    XCTAssertTrue(stage.alarm.isBusy)
    await stage.proven(.proven)
    XCTAssertEqual(stage.sent, ["disarm"])
    await stage.answer(.completed)
    XCTAssertEqual(stage.alarm.buttons?.phase(of: "disarm"), .sent)
  }

  func testCancelSendsNothing() async {
    let stage = stage()
    stage.alarm.tap("disarm")
    stage.alarm.cancel()
    stage.alarm.confirm()
    await stage.settle()
    XCTAssertTrue(stage.sent.isEmpty && stage.proofs.isEmpty)
    XCTAssertTrue(stage.alarm.isPressable("disarm"))
  }

  /// The system's list cannot take a button back after the delivery, so it stays where it is and says why.
  func testALockedWatchSendsNothingAndTheButtonStays() async {
    let stage = stage()
    stage.alarm.tap("night")
    stage.alarm.confirm()
    await stage.proven(.locked)
    XCTAssertTrue(stage.sent.isEmpty)
    XCTAssertEqual(stage.alarm.stoppedByLock, "night")
    XCTAssertEqual(stage.alarm.buttons?.inside, ["disarm", "home", "night"])
    XCTAssertTrue(stage.alarm.isPressable("night"))
    stage.alarm.tap("night")
    stage.alarm.confirm()
    await stage.proven(.proven)
    XCTAssertEqual(stage.sent, ["night"])
    XCTAssertNil(stage.alarm.stoppedByLock)
  }

  func testAClosedPasscodePromptSaysNothingOfTheLock() async {
    let stage = stage()
    stage.alarm.tap("night")
    stage.alarm.confirm()
    await stage.proven(.cancelled)
    XCTAssertTrue(stage.sent.isEmpty && stage.said.isEmpty)
    XCTAssertNil(stage.alarm.stoppedByLock)
    XCTAssertTrue(stage.alarm.isPressable("night"))
    XCTAssertFalse(stage.alarm.isBusy)
  }

  /// At the moments and in the words of the phone's notification.
  func testVoiceOverIsToldWhatBecomesOfATap() async throws {
    let stage = stage()
    let home = try XCTUnwrap(stage.alarm.buttons?.record("home"))
    stage.alarm.tap("home")
    XCTAssertEqual(stage.said, [AlarmText.status(of: home, phase: .sending)])
    await stage.answer(.failed("gone"))
    XCTAssertEqual(stage.said.count, 2)
    XCTAssertEqual(stage.said.last, AlarmText.status(of: home, phase: .failed(.expired)))
    stage.alarm.tap("night")
    stage.alarm.confirm()
    await stage.proven(.locked)
    XCTAssertEqual(stage.said.last, WatchAlarmText.locked())
  }

  func testAMissedNotificationSaysNothingOfWhereTheAlarmStands() async {
    let stage = Stage()
    stage.alarm.load(drawn(info(armed)), key: "k", missed: false, send: stage.send)
    XCTAssertEqual(stage.alarm.current, .mode("away"))
    stage.alarm.load(drawn(info(armed)), key: "k", missed: true, send: stage.send)
    XCTAssertNil(stage.alarm.current)
    stage.alarm.load(drawn(info(armed)), key: "k", missed: false, send: stage.send)
    stage.alarm.tap("home")
    await stage.answer(.completed)
    XCTAssertNil(stage.alarm.current, "nor once it was changed from here")
  }

  func testTheSameNotificationWithOtherCodesTakesThem() async {
    let stage = stage()
    stage.alarm.tap("home")
    await stage.answer(.failed("gone"))
    var fresh = armed
    fresh[1]["rule"] = "another-code"
    stage.alarm.load(drawn(info(fresh)), key: "k", missed: false, send: stage.send)
    XCTAssertEqual(stage.alarm.buttons?.record("home")?.action.ruleCode, "another-code")
    XCTAssertTrue(stage.alarm.isPressable("home"))
  }

  func testAProofOrAnAnswerForAnotherNotificationTouchesNothing() async {
    let stage = stage()
    stage.alarm.tap("disarm")
    stage.alarm.confirm()
    await stage.settle()
    stage.alarm.load(drawn(info(armed)), key: "k2", missed: false, send: stage.send)
    await stage.proven(.proven)
    XCTAssertTrue(stage.sent.isEmpty)
    stage.alarm.tap("home")
    await stage.settle()
    stage.alarm.load(drawn(info(armed)), key: "k3", missed: false, send: stage.send)
    await stage.answer(.completed)
    XCTAssertEqual(stage.alarm.buttons?.phase(of: "home"), .idle)
  }

  func testTheSameNotificationAgainKeepsWhatBecameOfATap() async {
    let stage = stage()
    stage.alarm.tap("home")
    await stage.settle()
    stage.alarm.load(drawn(info(armed)), key: "k", missed: true, send: stage.send)
    await stage.answer(.failed("gone"))
    XCTAssertEqual(stage.alarm.buttons?.phase(of: "home"), .failed(.expired))
    XCTAssertFalse(stage.alarm.isPressable("home"), "an expired code is said, not offered again")
    XCTAssertTrue(stage.alarm.missed)
  }

  // MARK: the request

  func testTheRequestIsThePhones() throws {
    let base = try XCTUnwrap(URL(string: "https://hub.example.test"))
    let request = try XCTUnwrap(
      ActionExecutor.ruleRequest(code: "a/b", notificationId: delivery, credentials: ApiCredentials(endpoint: base, token: "tok")))
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example.test/addon/pipeline-analytics/action/\(delivery)/a%2Fb")
    XCTAssertEqual(request.httpMethod, "POST")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer tok")
    XCTAssertNil(ActionExecutor.ruleRequest(code: "a", notificationId: "an-internal-id", credentials: ApiCredentials(endpoint: base, token: "t")))
  }

  func testTheCodeGoesToTheNotificationsHubOrNowhere() async throws {
    let record = try XCTUnwrap(ButtonRecord.decode(userInfo: info(armed)).first)
    var posted: [String] = []
    let post = { (code: String, hub: String) async -> ActionOutcome in
      posted.append("\(code) \(hub)")
      return .completed
    }
    let nowhere = await WatchRuleAction.sender(hub: nil, post: post)(record)
    XCTAssertEqual(nowhere, .failed(ActionExecutor.noCredentialsReason))
    XCTAssertTrue(posted.isEmpty)
    let sent = await WatchRuleAction.sender(hub: "hub-1", post: post)(record)
    XCTAssertEqual(sent, .completed)
    XCTAssertEqual(posted, ["code-disarm hub-1"])
  }

  func testWhatTheHubClientCameBackWith() {
    func phase(_ reply: WatchReview.Reply, failure code: Int? = nil) -> AlarmButtons.Phase {
      AlarmButtons.phase(
        for: WatchRuleAction.outcome(reply, failure: code.map { WatchNetFailure.make(domain: NSURLErrorDomain, code: $0, path: nil) }))
    }
    func body(_ text: String) -> Data { Data(text.utf8) }
    XCTAssertEqual(phase(.response(status: 200, body: body(#"{"ok":true}"#))), .sent)
    XCTAssertEqual(phase(.response(status: 410, body: body(#"{"reason":"expired"}"#))), .failed(.expired))
    XCTAssertEqual(phase(.response(status: 409, body: body(#"{"reason":"already-used"}"#))), .failed(.used))
    XCTAssertEqual(phase(.response(status: 409, body: body(#"{"reason":"refused","why":"already-in-mode"}"#))), .failed(.sameMode))
    XCTAssertEqual(phase(.response(status: 401, body: body(#"{"reason":"scope"}"#))), .failed(.notAllowed))
    XCTAssertEqual(phase(.response(status: 502, body: Data())), .unanswered)
    XCTAssertEqual(phase(.unpaired), .failed(.notAllowed))
    XCTAssertEqual(phase(.unreachable, failure: -1001), .unanswered, "it may have arrived")
    XCTAssertEqual(phase(.unreachable, failure: -1009), .failed(.notSent))
    XCTAssertEqual(phase(.unreachable), .failed(.notSent), "no address was tried")
    XCTAssertEqual(phase(.oversize), .unanswered)
    XCTAssertEqual(WatchRuleAction.plane, .controls, "a refusal never ends the pairing")
  }

  /// Only then may the hub client try the same code at another address.
  func testOnlyAFailureToConnectProvesThatNothingLeft() {
    func left(_ code: Int, domain: String = NSURLErrorDomain) -> Bool { !WatchNetFailure.make(domain: domain, code: code, path: nil).neverLeft }
    for code in [-1009, -1003, -1004] { XCTAssertFalse(left(code), "\(code)") }
    for code in [-1001, -1005, -1200] { XCTAssertTrue(left(code), "\(code)") }
    XCTAssertTrue(left(-1009, domain: "other"))
  }

  // MARK: the words

  func testTheConfirmation() throws {
    let buttons = try XCTUnwrap(drawn(info(armed + [raw("out", "bypass-input", device: "Door", locked: true), raw("anyway", "arm-anyway", locked: true)])))
    func words(_ id: String, _ current: AlarmButtons.Current?, _ language: String) throws -> WatchAlarmText.Confirmation {
      WatchAlarmText.confirmation(of: try XCTUnwrap(buttons.record(id)), current: current, preferredLanguages: [language])
    }
    let disarm = try words("disarm", .mode("away"), "it")
    XCTAssertEqual(disarm.question, "Disinserire l'allarme?")
    XCTAssertEqual(disarm.state, "Ora è inserito: Fuori")
    XCTAssertEqual(disarm.cancel, "Annulla")
    XCTAssertEqual(try words("night", .mode("away"), "en").question, "Arm Night?")
    XCTAssertEqual(try words("out", .disarmed, "en").question, "Exclude Door until the alarm is disarmed?")
    XCTAssertEqual(try words("out", .disarmed, "en").state, "The alarm is disarmed")
    XCTAssertEqual(try words("anyway", nil, "en").question, "Title anyway?")
    XCTAssertNil(try words("anyway", nil, "en").state)
  }

  func testEveryGlyphIsInTheCatalog() {
    for mode in AlarmText.modes + ["another"] { XCTAssertNotNil(CatalogIcons.path(for: WatchAlarmText.glyph(of: .mode(mode))), mode) }
    for buttons in [armed, [raw("a", "bypass-input"), raw("b", "arm-anyway"), raw("c", "disarm")]] {
      for record in ButtonRecord.decode(userInfo: info(buttons)) { XCTAssertNotNil(CatalogIcons.path(for: WatchAlarmText.glyph(of: record))) }
    }
    for key in ["ellipsis", "check", "circle-question-mark", "triangle-alert"] { XCTAssertNotNil(CatalogIcons.path(for: key)) }
  }
}
