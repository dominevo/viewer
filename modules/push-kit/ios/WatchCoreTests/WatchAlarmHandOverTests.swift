import LocalAuthentication
import XCTest

@testable import PushKitCore
@testable import WatchCore

/// planning#1550: from the alarm push exactly as the hub's code builds it (`scripts/generate-alarm-vectors.ts`) to the buttons
/// on the watch, and what the watch app's own files must keep doing with them.
@MainActor
final class WatchAlarmHandOverTests: XCTestCase {
  private let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
  private let slot = PushSlot.hub(key: "server-a")
  private let publicAddress = "https://hub.example.test"

  private func json(_ name: String) throws -> [String: Any] {
    let data = try Data(contentsOf: root.appendingPathComponent("Tests/Fixtures/\(name)"))
    return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
  }

  private func opened(_ kind: String) throws -> (push: [String: Any], payload: PushPayload) {
    let vector = try json("vector-alarm-\(kind).json")
    let push = try XCTUnwrap(vector["userInfo"] as? [String: Any])
    let pem = try XCTUnwrap(json(try XCTUnwrap(vector["key"] as? String))["privateKey"] as? String)
    let decryptor = try EnvelopeDecryptor(privateKeyPEM: pem)
    return (push, try PushPayload.parse(userInfo: push) { try decryptor.decrypt($0) })
  }

  /// The notification as the phone's service extension leaves it for the watch.
  private func delivered(_ kind: String, openedBy: PushSlot?, endpoint: String?) throws -> [AnyHashable: Any] {
    let (push, payload) = try opened(kind)
    var info: [AnyHashable: Any] = push
    let built = ActionCategoryBuilder.build(categoryId: "c", actions: payload.actions, hasToken: false, hasHubAccess: false, groupsMutes: false)
    info[PushKitUserInfo.buttons] = ActionCategoryBuilder.userInfoValue(for: built.buttons)
    info[PushKitUserInfo.slotHub] = NotificationHub.userInfoValue(for: payload, openedBy: openedBy) { $0 == self.slot ? endpoint : nil }
    return info
  }

  private func record(_ id: String, public address: String?) -> WatchPairingRecord {
    WatchPairingRecord(
      deviceId: 1, hubId: id, hubName: id, hubBase: "https://\(id).local.test", mediaBase: WatchMediaBase(public: address, local: nil),
      credential: WatchCredential(token: "t", expiresAt: 0, refreshAfter: 0), phoneKey: nil)
  }

  private func drawn(_ info: [AnyHashable: Any], book: WatchPairingBook) -> AlarmButtons? {
    AlarmButtons.onWatch(userInfo: info, hub: book.hubId(namedBy: NotificationHub.address(in: info)), unlocked: { true })
  }

  func testTheHubNamesNoAddressBesideAlarmButtonsYetTheWatchDrawsThem() throws {
    let book = WatchPairingBook(records: [record("other", public: "https://other.example.test"), record("mine", public: publicAddress)])
    let expected = [
      "triggered": [AlarmMark.Role.disarm, .bypassInput, .arm, .arm], "disarmed": [.arm, .arm, .arm], "refused": [.armAnyway, .arm, .arm, .arm],
    ]
    for (kind, roles) in expected {
      let payload = try opened(kind).payload
      XCTAssertNil(payload.hub, kind)
      XCTAssertNil(payload.capability, kind)
      let info = try delivered(kind, openedBy: slot, endpoint: publicAddress)
      XCTAssertNil(info[PushKitUserInfo.hub], kind)
      XCTAssertEqual(book.hubId(namedBy: NotificationHub.address(in: info)), "mine", kind)
      XCTAssertEqual(drawn(info, book: book)?.records.compactMap { $0.action.alarm?.role }, roles, kind)
    }
  }

  func testWithoutTheRegistrationsAddressTheButtonsStayWithTheSystem() throws {
    let book = WatchPairingBook(records: [record("mine", public: publicAddress)])
    XCTAssertNil(drawn(try delivered("triggered", openedBy: slot, endpoint: nil), book: book))
    XCTAssertNil(drawn(try delivered("triggered", openedBy: slot, endpoint: "http://hub.example.test"), book: book))
    XCTAssertNil(drawn(try delivered("triggered", openedBy: nil, endpoint: publicAddress), book: book), "an unsealed push proves no hub")
    XCTAssertNil(drawn(try delivered("triggered", openedBy: .legacy, endpoint: publicAddress), book: book), "another slot's address")
  }

  func testTwoHubsAtOneAddressNameNeither() throws {
    let book = WatchPairingBook(records: [record("one", public: publicAddress), record("two", public: publicAddress)])
    XCTAssertNil(book.record(matchingBase: publicAddress))
    XCTAssertEqual(book.target(forBase: publicAddress), .none)
    XCTAssertNil(drawn(try delivered("triggered", openedBy: slot, endpoint: publicAddress), book: book))
    XCTAssertEqual(book.hubId(namedBy: "https://two.local.test"), "two")
  }

  func testOnlyAnAlarmNotificationCarriesTheAddressAndItOpensNothingElse() throws {
    let snooze = try PushPayload.parse(userInfo: ["bdy": "x", "act": [["t": "RULE", "c": "a", "title": "Open the gate"]]]) { _ in Data() }
    XCTAssertNil(NotificationHub.userInfoValue(for: snooze, openedBy: slot) { _ in self.publicAddress })
    let info = try delivered("triggered", openedBy: slot, endpoint: publicAddress)
    XCTAssertNil(PushActionAccess(userInfo: info))
    XCTAssertEqual(NotificationHub.address(in: [PushKitUserInfo.hub: "a", PushKitUserInfo.slotHub: "b"]), "a")
  }

  // MARK: the proof

  func testAClosedPromptIsNotALockedWatch() {
    XCTAssertEqual(WatchProof(success: true, error: nil), .proven)
    for code in [LAError.Code.userCancel, .systemCancel, .appCancel] { XCTAssertEqual(WatchProof(success: false, error: LAError(code)), .cancelled) }
    for code in [LAError.Code.authenticationFailed, .notInteractive, .passcodeNotSet] {
      XCTAssertEqual(WatchProof(success: false, error: LAError(code)), .locked)
    }
    XCTAssertEqual(WatchProof(success: false, error: nil), .locked)
  }

  // MARK: the watch app's and the extension's side (not compiled here: read from their files)

  private func source(_ path: String) throws -> String { try String(contentsOf: root.appendingPathComponent(path), encoding: .utf8) }

  private func assertSays(_ path: String, _ line: String, _ why: String) throws {
    XCTAssertTrue(try source(path).contains(line), "\(path): \(why)")
  }

  func testTheExtensionWritesTheAddressOfTheSlotThatOpenedThePush() throws {
    let path = "ServiceExtension/NotificationService.swift"
    try assertSays(path, "NotificationHub.userInfoValue(for: payload, openedBy: openedBy, endpoint: { $0 == slot ? registeredAddress : nil })", "the opening slot")
    try assertSays(path, "content.userInfo[PushKitUserInfo.slotHub] = hub", "written")
    try assertSays("Watch/WatchAlarmSend.swift", "WatchHub.shared.hubId(namedBy: NotificationHub.address(in: userInfo))", "read back")
  }

  func testTheProofsAreAskedAsTheyShould() throws {
    try assertSays("Watch/LongLookController.swift", "unlocked: WatchLock.isProvenSilently)", "the silent proof")
    try assertSays("Watch/NotificationPage.swift", "unlocked: { WatchLock.canProve })", "only where a proof can be given")
    let lock = try source("Watch/WatchLock.swift")
    XCTAssertTrue(lock.contains("policy = LAPolicy.deviceOwnerAuthenticationWithWristDetection"))
    XCTAssertTrue(lock.contains("static var canProve: Bool { LAContext().canEvaluatePolicy(policy, error: nil) }"))
    let silent = lock[try XCTUnwrap(lock.range(of: "func isProvenSilently()")).upperBound..<XCTUnwrap(lock.range(of: "func prove()")).lowerBound]
    let quiet = try XCTUnwrap(silent.range(of: "context.interactionNotAllowed = true"), "it may not ask for the passcode")
    XCTAssertLessThan(quiet.upperBound, try XCTUnwrap(silent.range(of: "evaluatePolicy(")).lowerBound)
  }

  func testBothSurfacesHoldTheNotificationOpenAndDrawEachButtonOnce() throws {
    for host in ["Watch/LongLookView.swift", "Watch/NotificationPage.swift"] {
      try assertSays(host, "WatchAlarm(prove: WatchLock.prove, announce: WatchAlarmSend.announce)", "proof and voice")
    }
    for host in ["Watch/LongLookView.swift", "Watch/NotificationPage.swift"] {
      try assertSays(host, "actions.closes(liveUp: model.liveUp || alarm.isBusy)", "it does not close over a command")
    }
    try assertSays("Watch/NotificationPage.swift", "confirming: actions.confirming != nil || alarm.isBusy)", "it does not close over a command")
    try assertSays("Watch/NotificationPage.swift", "drawn: buttons?.inside ?? [])", "not drawn twice")
    try assertSays("Watch/NotificationActions.swift", "hasAccess: PushActionAccess(userInfo: userInfo) != nil, drawn: drawn)", "not drawn twice")
    try assertSays("Watch/WatchAlarmView.swift", "WatchAlarmConfirmView(record: record, current: alarm.current,", "no stale state in the question")
    try assertSays("Watch/WatchAlarmView.swift", "buttons: buttons, missed: alarm.missed,", "no stale state in the buttons")
  }

  func testTheSendIsMadeOnceToTheNotificationsHub() throws {
    let send = "Watch/WatchAlarmSend.swift"
    try assertSays(send, "WatchRuleAction.sender(hub: hub(of: userInfo))", "the notification's hub")
    try assertSays(send, "authorized(hub: .hub(hub), plane: WatchRuleAction.plane, once: true)", "once")
    try assertSays(send, "if case .unreachable(let met) = result { failure = met }", "what became of it")
    try assertSays("Watch/WatchHub.swift", "if once, !failure.neverLeft { return .unreachable(failure) }", "once")
  }

  func testAnotherNotificationInTheSameControllerStartsOver() throws {
    try assertSays("Watch/LongLookController.swift", "if buttons.replaces(previous) { stage.startOver() }", "text and buttons of the same one")
    try assertSays("Watch/LongLookController.swift", "(stage.shown.model, stage.shown.actions, stage.shown.alarm)", "all of one set")
    try assertSays("Watch/LongLookView.swift", "    shown = LongLookSet()\n", "a new set")
  }

  func testTheButtonsStandUnderTheTextAndAboveTheMedia() throws {
    let view = try source("Watch/LongLookView.swift")
    let body = view[try XCTUnwrap(view.range(of: "struct NotificationBody")).upperBound...]
    let order = try ["WatchBodyText(", "WatchAlarmSection(", "sceneBanner\n", "pane\n"].map { try XCTUnwrap(body.range(of: $0)).lowerBound }
    XCTAssertEqual(order, order.sorted())
  }
}
