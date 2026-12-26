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
    info[PushKitUserInfo.slot] = (openedBy ?? .legacy).id
    info[PushKitUserInfo.slotHub] = NotificationHub.userInfoValue(for: payload, openedBy: openedBy) { $0 == self.slot ? endpoint : nil }
    return info
  }

  private func record(_ id: String, public address: String?, local: String? = nil, key: String? = "server-a") -> WatchPairingRecord {
    WatchPairingRecord(
      deviceId: 1, hubId: id, hubName: id, hubBase: "https://\(id).local.test", mediaBase: WatchMediaBase(public: address, local: local),
      credential: WatchCredential(token: "t", expiresAt: 0, refreshAfter: 0), phoneKey: key)
  }

  private func hub(_ info: [AnyHashable: Any], _ book: WatchPairingBook) -> String? {
    book.hubId(namedBy: NotificationHub.address(in: info), slot: info[PushKitUserInfo.slot] as? String)
  }

  private func drawn(_ info: [AnyHashable: Any], book: WatchPairingBook) -> AlarmButtons? {
    AlarmButtons.onWatch(userInfo: info, hub: hub(info, book), unlocked: { true })
  }

  func testTheHubNamesNoAddressBesideAlarmButtonsYetTheWatchDrawsThem() throws {
    let book = WatchPairingBook(records: [record("other", public: "https://other.example.test", key: "server-b"), record("mine", public: publicAddress)])
    let expected = [
      "triggered": [AlarmMark.Role.disarm, .bypassInput, .arm, .arm], "disarmed": [.arm, .arm, .arm], "refused": [.armAnyway, .arm, .arm, .arm],
    ]
    for (kind, roles) in expected {
      let payload = try opened(kind).payload
      XCTAssertNil(payload.hub, kind)
      XCTAssertNil(payload.capability, kind)
      let info = try delivered(kind, openedBy: slot, endpoint: publicAddress)
      XCTAssertNil(info[PushKitUserInfo.hub], kind)
      XCTAssertEqual(hub(info, book), "mine", kind)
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
    let book = WatchPairingBook(records: [record("one", public: publicAddress), record("two", public: publicAddress, key: "server-b")])
    XCTAssertNil(book.record(matchingBase: publicAddress))
    XCTAssertEqual(book.target(forBase: publicAddress), .none)
    XCTAssertNil(drawn(try delivered("triggered", openedBy: slot, endpoint: publicAddress), book: book))
    XCTAssertEqual(book.hubId(namedBy: "https://two.local.test", slot: PushSlot.hub(key: "server-b").id), "two")
  }

  /// The phone knows two homes, the watch only the second. The first has no tunnel, and its address on its own network is the
  /// second's on its own.
  func testAHomeTheWatchDoesNotHoldIsNotTheOneAtTheSameLocalAddress() throws {
    let shared = "https://192.0.2.10:4443"
    let book = WatchPairingBook(records: [record("second", public: publicAddress, local: shared, key: "server-b")])
    XCTAssertEqual(book.record(matchingBase: shared)?.hubId, "second")
    let info = try delivered("triggered", openedBy: slot, endpoint: shared)
    XCTAssertEqual(NotificationHub.address(in: info), shared)
    XCTAssertNil(hub(info, book))
    XCTAssertNil(drawn(info, book: book))
    XCTAssertEqual(book.hubId(namedBy: shared, slot: PushSlot.hub(key: "server-b").id), "second")
  }

  func testWithoutThePhonesKeyOrASlotOfTheHubNoHubIsNamed() {
    let keyed = WatchPairingBook(records: [record("mine", public: publicAddress)])
    XCTAssertEqual(keyed.hubId(namedBy: publicAddress, slot: slot.id), "mine")
    XCTAssertNil(keyed.hubId(namedBy: publicAddress, slot: PushSlot.legacy.id))
    XCTAssertNil(keyed.hubId(namedBy: publicAddress, slot: nil))
    let unkeyed = WatchPairingBook(records: [record("mine", public: publicAddress, key: nil)])
    XCTAssertNil(unkeyed.hubId(namedBy: publicAddress, slot: slot.id))
    XCTAssertNil(unkeyed.hubId(namedBy: publicAddress, slot: nil))
  }

  func testANotificationWithARulesButtonCarriesTheAddressAndItOpensNothingElse() throws {
    func written(_ button: [String: Any]) throws -> String? {
      let payload = try PushPayload.parse(userInfo: ["n": "dlv_AbCdEfGhIjKlMnOpQrStUv", "bdy": "x", "act": [button]]) { _ in Data() }
      XCTAssertEqual(payload.actions.count, 1)
      return NotificationHub.userInfoValue(for: payload, openedBy: slot) { _ in self.publicAddress }
    }
    XCTAssertEqual(try written(["t": "RULE", "c": "a", "title": "Open the gate"]), publicAddress, "any rule's, not the alarm's alone (planning#1635)")
    XCTAssertNil(try written(["type": "NAVIGATE", "value": "https://hub.example.test/x", "title": "Look"]))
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
    try assertSays(path, "let registeredAddress = registeredAddress(config: config, slot: slot)", "of that slot, not the legacy one")
    try assertSays(path, "return try RegistrationStore(config: config, slot: slot).apiEndpoint()", "of that slot, not the legacy one")
    try assertSays(path, "content.userInfo[PushKitUserInfo.slot] = slot.id", "the slot itself")
    try assertSays(
      "Watch/WatchAlarmSend.swift",
      "WatchHub.shared.hubId(namedBy: NotificationHub.address(in: userInfo), slot: userInfo[PushKitUserInfo.slot] as? String)", "read back")
    try assertSays(
      "Watch/WatchHub.swift",
      "func hubId(namedBy base: String?, slot: String?) -> String? { keeper.load().hubId(namedBy: base, slot: slot) }",
      "the named hub, never the active one")
  }

  func testTheProofsAreAskedAsTheyShould() throws {
    try assertSays("Watch/LongLookController.swift", "lazy var isUnlocked = WatchLock.isProvenSilently()", "one silent proof for the whole notification")
    for buttons in ["AlarmButtons.onWatch(", "WatchNotificationOpen.rules("] {
      try assertSays("Watch/LongLookController.swift", "\(buttons)userInfo: snapshot.userInfo, hub: hub, unlocked: { isUnlocked })", "it is asked")
      try assertSays("Watch/NotificationPage.swift", "\(buttons)userInfo: userInfo, hub: hub, unlocked: { WatchLock.canProve })", "only where a proof can be given")
    }
    try assertSays("Watch/NotificationPage.swift", "proves: WatchLock.canProve)", "nor any other button that needs one")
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
      try assertSays(host, "WatchActions(prove: WatchLock.prove, announce: WatchAlarmSend.announce)", "proof and voice")
      try assertSays(host, "WatchActionsSection(actions: actions, opens: model.opens", "one view for the buttons")
    }
    for host in ["Watch/LongLookView.swift", "Watch/NotificationPage.swift"] {
      try assertSays(host, "actions.closes(held: model.liveUp || alarm.isBusy)", "it does not close over a command")
    }
    try assertSays("Watch/NotificationPage.swift", "confirming: actions.isAsking || alarm.isBusy)", "it does not close over a command")
    try assertSays("Watch/NotificationPage.swift", "drawn: buttons?.inside ?? [],", "not drawn twice")
    try assertSays("Watch/WatchActionsView.swift", "WatchAlarmConfirmView(record: button, current: nil,", "where the alarm stands is not its matter")
    try assertSays("Watch/WatchAlarmView.swift", "WatchAlarmConfirmView(record: record, current: alarm.current,", "no stale state in the question")
    try assertSays("Watch/WatchAlarmView.swift", "buttons: buttons, missed: alarm.missed,", "no stale state in the buttons")
  }

  func testTheSendIsMadeOnceToTheNotificationsHub() throws {
    let send = "Watch/WatchAlarmSend.swift"
    try assertSays(send, "WatchRuleAction.sender(hub: hub(of: userInfo))", "the notification's hub")
    try assertSays(send, "authorized(hub: .hub(hub), plane: WatchRuleAction.plane, once: true)", "once")
    try assertSays(send, "if case .unreachable(let met) = result { failure = met }", "what became of it")
    try assertSays(send, "WatchNotificationRuns.sender(rule: rule)", "a rule's button takes the same way")
    for host in ["Watch/LongLookController.swift", "Watch/NotificationPage.swift"] {
      try assertSays(host, "let rule = WatchAlarmSend.sender(userInfo:", "one way for the alarm's and the rule's")
    }
    try assertSays("Watch/WatchHub.swift", "if once, !failure.neverLeft { return .unreachable(failure) }", "once")
  }

  func testAnotherNotificationInTheSameControllerStartsOver() throws {
    try assertSays("Watch/LongLookController.swift", "if buttons.replaces(previous) { stage.startOver() }", "text and buttons of the same one")
    try assertSays("Watch/LongLookController.swift", "(stage.shown.model, stage.shown.actions, stage.shown.alarm)", "all of one set")
    try assertSays("Watch/LongLookView.swift", "    shown = LongLookSet()\n", "a new set")
  }

  func testTheNotificationsButtonsComeAfterTheMediaAndWhatComesLateAfterThem() throws {
    let view = try source("Watch/LongLookView.swift")
    let order = try ["      NotificationBody(model", "WatchActionsSection(", "LongLookRows(model"].map { try XCTUnwrap(view.range(of: $0)).lowerBound }
    XCTAssertEqual(order, order.sorted())
  }

  func testTheButtonsStandUnderTheTextAndAboveTheMedia() throws {
    let view = try source("Watch/LongLookView.swift")
    let body = view[try XCTUnwrap(view.range(of: "struct NotificationBody")).upperBound...]
    let order = try ["WatchBodyText(", "WatchAlarmSection(", "sceneBanner\n", "pane\n"].map { try XCTUnwrap(body.range(of: $0)).lowerBound }
    XCTAssertEqual(order, order.sorted())
  }
}
