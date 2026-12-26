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
        credential: WatchCredential(token: "t", expiresAt: 0, refreshAfter: 0), phoneKey: nil)
    }
    var book = WatchPairingBook()
    book.add(record("one"))
    XCTAssertEqual(book.hubId(namedBy: "https://one.example.test"), "one")
    // `target` takes a lone hub for any address; a code must not go there.
    XCTAssertEqual(book.target(forBase: "https://other.example.test"), .active)
    XCTAssertNil(book.hubId(namedBy: "https://other.example.test"))
    XCTAssertNil(book.hubId(namedBy: nil))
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

  /// A rule button that is not the alarm's still goes with a missed notification.
  func testAMissedNotificationKeepsTheAlarmsButtonsOnly() {
    let answer: [String: Any] = ["id": "answer", "type": "RULE", "title": "Answer", "rule": "a"]
    XCTAssertEqual(WatchLongLook.droppedActionIdentifiers(userInfo: info(armed + [answer]), missed: true), ["answer"])
  }

  // MARK: a tap

  /// One notification on screen; `prove` and `send` are answered by the test.
  @MainActor
  private final class Stage {
    var proofs: [CheckedContinuation<Bool, Never>] = []
    var sent: [String] = []
    var answers: [CheckedContinuation<ActionOutcome, Never>] = []
    lazy var alarm = WatchAlarm(prove: { [unowned self] in await withCheckedContinuation { self.proofs.append($0) } })

    func send(_ record: ButtonRecord) async -> ActionOutcome {
      sent.append(record.identifier)
      return await withCheckedContinuation { answers.append($0) }
    }
    func settle() async { for _ in 0..<20 { await Task.yield() } }
    func proven(_ value: Bool) async {
      await settle()
      proofs.removeFirst().resume(returning: value)
      await settle()
    }
    func answer(_ outcome: ActionOutcome) async {
      await settle()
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
    await stage.proven(true)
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
    await stage.proven(false)
    XCTAssertTrue(stage.sent.isEmpty)
    XCTAssertEqual(stage.alarm.stoppedByLock, "night")
    XCTAssertEqual(stage.alarm.buttons?.inside, ["disarm", "home", "night"])
    XCTAssertTrue(stage.alarm.isPressable("night"))
    stage.alarm.tap("night")
    stage.alarm.confirm()
    await stage.proven(true)
    XCTAssertEqual(stage.sent, ["night"])
    XCTAssertNil(stage.alarm.stoppedByLock)
  }

  func testAProofOrAnAnswerForAnotherNotificationTouchesNothing() async {
    let stage = stage()
    stage.alarm.tap("disarm")
    stage.alarm.confirm()
    await stage.settle()
    stage.alarm.load(drawn(info(armed)), key: "k2", missed: false, send: stage.send)
    await stage.proven(true)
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

  func testWhatTheHubClientCameBackWith() {
    func phase(_ reply: WatchReview.Reply, sent: Bool = true) -> AlarmButtons.Phase {
      AlarmButtons.phase(for: WatchRuleAction.outcome(reply, sent: sent))
    }
    func body(_ text: String) -> Data { Data(text.utf8) }
    XCTAssertEqual(phase(.response(status: 200, body: body(#"{"ok":true}"#))), .sent)
    XCTAssertEqual(phase(.response(status: 410, body: body(#"{"reason":"expired"}"#))), .failed(.expired))
    XCTAssertEqual(phase(.response(status: 409, body: body(#"{"reason":"already-used"}"#))), .failed(.used))
    XCTAssertEqual(phase(.response(status: 409, body: body(#"{"reason":"refused","why":"already-in-mode"}"#))), .failed(.sameMode))
    XCTAssertEqual(phase(.response(status: 401, body: body(#"{"reason":"scope"}"#))), .failed(.notAllowed))
    XCTAssertEqual(phase(.response(status: 502, body: Data())), .unanswered)
    XCTAssertEqual(phase(.unpaired), .failed(.notAllowed))
    XCTAssertEqual(phase(.unreachable), .unanswered)
    XCTAssertEqual(phase(.unreachable, sent: false), .failed(.notSent))
    XCTAssertEqual(WatchRuleAction.plane, .controls, "a refusal never ends the pairing")
  }

  /// Only then may the hub client try the same code at another address.
  func testOnlyAFailureToConnectProvesThatNothingLeft() {
    func left(_ code: Int, domain: String = NSURLErrorDomain) -> Bool { !WatchNetFailure.make(domain: domain, code: code, path: nil).neverLeft }
    for code in [-1009, -1003, -1004] { XCTAssertFalse(left(code), "\(code)") }
    for code in [-1001, -1005, -1200] { XCTAssertTrue(left(code), "\(code)") }
    XCTAssertTrue(left(-1009, domain: "other"))
  }

  // MARK: the watch app's side (not compiled here)

  func testTheLongLookAsksTheSilentProofAndTheSendIsMadeOnce() throws {
    func source(_ path: String) throws -> String {
      let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
      return try String(contentsOf: root.appendingPathComponent(path), encoding: .utf8)
    }
    XCTAssertTrue(try source("Watch/LongLookController.swift").contains("unlocked: WatchLock.isProvenSilently)"))
    for host in ["Watch/LongLookController.swift", "Watch/NotificationPage.swift"] {
      XCTAssertTrue(try source(host).contains("WatchAlarm(prove: WatchLock.prove)"), host)
    }
    let send = try source("Watch/WatchAlarmSend.swift")
    XCTAssertTrue(send.contains("authorized(hub: .hub(hub), plane: WatchRuleAction.plane, once: true)"))
    XCTAssertTrue(try source("Watch/WatchHub.swift").contains("if once, !failure.neverLeft { return .unreachable(failure) }"))
    XCTAssertTrue(try source("Watch/WatchLock.swift").contains("policy = LAPolicy.deviceOwnerAuthenticationWithWristDetection"))
    let view = try source("Watch/LongLookView.swift")
    let body = view[try XCTUnwrap(view.range(of: "struct NotificationBody")).upperBound...]
    let order = try ["WatchBodyText(", "WatchAlarmSection(", "sceneBanner\n", "pane\n"].map { try XCTUnwrap(body.range(of: $0)).lowerBound }
    XCTAssertEqual(order, order.sorted(), "right under the text, above the media")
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
