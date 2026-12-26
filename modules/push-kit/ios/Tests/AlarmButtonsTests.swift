import UserNotifications
import XCTest

@testable import PushKitCore

/// The alarm's buttons drawn inside the expanded notification (planning#1550): which buttons are the alarm's, where each one
/// is after a tap, and what stays in the system's list.
final class AlarmButtonsTests: XCTestCase {
  private let ref = "dlv_AbCdEfGhIjKlMnOpQrStUv"

  private func rule(_ code: String, _ title: String, alarm: [String: Any]? = nil, locked: Bool = false) -> [String: Any] {
    var raw: [String: Any] = ["t": "RULE", "c": code, "title": title]
    if let alarm { raw["alarm"] = alarm }
    if locked { raw["authenticationRequired"] = true }
    return raw
  }

  /// The buttons as the content extension reads them: parsed, handed over by the service extension, decoded.
  private func records(_ acts: [[String: Any]]) throws -> [ButtonRecord] {
    let blob = try JSONSerialization.data(withJSONObject: ["act": acts])
    let payload = try PushPayload.parse(userInfo: ["e": "sealed", "n": ref], language: "en") { _ in blob }
    let built = ActionCategoryBuilder.build(categoryId: "C", actions: payload.actions, hasToken: false, hasHubAccess: true)
    // `userInfo` crosses processes as a property list.
    let plist = try PropertyListSerialization.data(
      fromPropertyList: ActionCategoryBuilder.userInfoValue(for: built.buttons), format: .binary, options: 0)
    let value = try PropertyListSerialization.propertyList(from: plist, format: nil)
    return ButtonRecord.decode(userInfo: [PushKitUserInfo.buttons: value])
  }

  private func disarmed() throws -> [ButtonRecord] {
    try records([
      rule("a", "Arm home", alarm: ["do": "arm", "mode": "home"]), rule("b", "Arm away", alarm: ["do": "arm", "mode": "away"]),
      rule("c", "Arm night", alarm: ["do": "arm", "mode": "night"]),
    ])
  }

  private func triggered() throws -> [ButtonRecord] {
    try records([
      rule("d", "Disarm", alarm: ["do": "disarm"]),
      rule("x", "Bypass until disarm", alarm: ["do": "bypass-input", "device": "Garden camera", "camera": true]),
      ["t": "SNOOZE", "v": 30], rule("o", "Open the gate"), ["t": "DELETE"],
    ])
  }

  // MARK: which buttons are the alarm's

  func testTheMarkerSurvivesTheHandOver() throws {
    let marks = try triggered().map(\.action.alarm)
    XCTAssertEqual(marks[0], AlarmMark(role: .disarm))
    XCTAssertEqual(try live("home", modes: []).first?.action.alarm, AlarmMark(role: .disarm, current: "home"))
    XCTAssertEqual(marks[1], AlarmMark(role: .bypassInput, device: "Garden camera", camera: true))
    XCTAssertEqual(Array(marks[2...]), [nil, nil, nil])
    XCTAssertEqual(try disarmed().map(\.action.alarm?.mode), ["home", "away", "night"])
  }

  func testOnlyAMarkedRuleButtonIsDrawn() throws {
    XCTAssertEqual(AlarmButtons(try triggered(), unlocked: { true })?.rows.map(\.identifier), ["pk.0", "pk.1"])
    XCTAssertEqual(AlarmButtons(try disarmed(), unlocked: { true })?.arms.map(\.identifier), ["pk.0", "pk.1", "pk.2"])
    // An older hub, a title that only sounds like the alarm's, an operation this build does not know, a malformed marker.
    for mark in [nil, ["do": "arm-all"], ["mode": "home"], [:]] as [[String: Any]?] {
      let list = try records([rule("d", "Disarm", alarm: mark)])
      XCTAssertNil(AlarmButtons(list, unlocked: { true }))
      XCTAssertEqual(ActionCategoryBuilder.actionsToShow(for: list, hidingVerdicts: false, drawnInside: [])?.count, 1)
    }
    XCTAssertNil(AlarmButtons(try records([["t": "SNOOZE", "v": 30, "alarm": ["do": "disarm"]]]), unlocked: { true }))
    XCTAssertNil(AlarmButtons([], unlocked: { true }))
  }

  // MARK: the mode the alarm is in

  /// A notification of an alarm that is not disarmed, as the hub sends it: every button asks for the unlock.
  private func live(_ current: String?, modes: [String], exclude: Bool = false) throws -> [ButtonRecord] {
    var first: [String: Any] = ["do": "disarm"]
    if let current { first["current"] = current }
    return try records(
      [rule("d", "Disarm", alarm: first, locked: true)]
        + (exclude ? [rule("x", "Bypass until disarm", alarm: ["do": "bypass-input", "device": "Garden camera"], locked: true)] : [])
        + modes.map { rule($0, "Arm \($0)", alarm: ["do": "arm", "mode": $0], locked: true) })
  }

  func testTheCurrentModeStandsInItsPlaceAndIsNoButton() throws {
    for (current, others, drawn) in [
      ("home", ["away", "night"], ["current.home", "pk.1", "pk.2"]), ("away", ["home", "night"], ["pk.1", "current.away", "pk.2"]),
      ("night", ["home", "away"], ["pk.1", "pk.2", "current.night"]), ("away", [], ["current.away"]),
    ] as [(String, [String], [String])] {
      var buttons = try XCTUnwrap(AlarmButtons(try live(current, modes: others), unlocked: { true }))
      XCTAssertEqual(buttons.tiles.map(\.id), drawn)
      XCTAssertEqual(buttons.current, .mode(current))
      XCTAssertEqual(buttons.inside.count, others.count + 1, "it takes no button from the system's list")
      XCTAssertEqual(buttons.begin("current.\(current)", unlocked: { true }), .nothing)
    }
  }

  func testDisarmIsTheCurrentOneOnADisarmedAlarm() throws {
    let list = try records([
      rule("a", "Arm home", alarm: ["do": "arm", "mode": "home", "current": "disarmed"]),
      rule("b", "Arm away", alarm: ["do": "arm", "mode": "away"]),
    ])
    let buttons = try XCTUnwrap(AlarmButtons(list, unlocked: { false }), "free on a locked phone")
    XCTAssertEqual(buttons.current, .disarmed)
    XCTAssertEqual(buttons.tiles.map(\.id), ["pk.0", "pk.1"])
    XCTAssertTrue(buttons.rows.isEmpty, "Disarm is drawn, not offered")
  }

  /// An older hub says nothing, a newer one may say a mode this build has no word for: the notification is as it was.
  func testNoCurrentOneWithoutAWordForIt() throws {
    for current in [nil, "garage", ""] as [String?] {
      let buttons = try XCTUnwrap(AlarmButtons(try live(current, modes: ["home", "away"]), unlocked: { true }))
      XCTAssertNil(buttons.current)
      XCTAssertEqual(buttons.tiles.map(\.id), ["pk.1", "pk.2"])
    }
    XCTAssertNil(AlarmButtons(try disarmed(), unlocked: { true })?.current)
    // Offered and current at once: the button wins, it is not drawn twice.
    XCTAssertEqual(AlarmButtons(try live("home", modes: ["home"]), unlocked: { true })?.tiles.map(\.id), ["pk.1"])
  }

  func testOnALockedPhoneTheOtherModesWaitInTheSystemsListForTheUnlock() throws {
    let list = try live("home", modes: ["away", "night"], exclude: true)
    XCTAssertNil(AlarmButtons(list, unlocked: { false }), "nothing to press here: no lone current mode either")
    let menu = try XCTUnwrap(ActionCategoryBuilder.actionsToShow(for: list, hidingVerdicts: false))
    XCTAssertEqual(menu.map(\.title), ["Disarm", "Bypass until disarm", "Arm away", "Arm night"])
    XCTAssertTrue(menu.allSatisfy { $0.options.contains(.authenticationRequired) })
    var buttons = try XCTUnwrap(AlarmButtons(list, unlocked: { true }))
    XCTAssertEqual(buttons.begin("pk.2", unlocked: { false }), .movedToMenu)
    XCTAssertNil(buttons.current)
    XCTAssertTrue(buttons.tiles.isEmpty)
  }

  /// The mode changes come after what a notification had already: mute and rule buttons keep their place in the list.
  func testTheOtherButtonsOfTheListStay() throws {
    let list = try records([
      rule("o", "Open the gate"), ["t": "SNOOZE", "v": 30], rule("d", "Disarm", alarm: ["do": "disarm", "current": "home"], locked: true),
      rule("b", "Arm away", alarm: ["do": "arm", "mode": "away"], locked: true),
      rule("c", "Arm night", alarm: ["do": "arm", "mode": "night"], locked: true), ["t": "DELETE"],
    ])
    let inside = try XCTUnwrap(AlarmButtons(list, unlocked: { true })).inside
    for hidden in [[], inside] as [Set<String>] {
      let menu = try XCTUnwrap(ActionCategoryBuilder.actionsToShow(for: list, hidingVerdicts: false, drawnInside: hidden))
      XCTAssertEqual(Set(menu.map(\.identifier)).union(hidden).count, 6)
      XCTAssertEqual(Array(menu.map(\.identifier).prefix(2)), ["pk.0", "pk.1"])
    }
  }

  func testTheCurrentOneIsCalledCurrent() {
    func label(_ current: AlarmButtons.Current, _ language: String) -> AlarmText.Label { AlarmText.label(of: current, preferredLanguages: [language]) }
    XCTAssertEqual(label(.mode("away"), "en"), .init(title: "Away", detail: "Current"))
    XCTAssertEqual(label(.mode("away"), "it"), .init(title: "Fuori", detail: "Attuale"))
    XCTAssertEqual(label(.disarmed, "en"), .init(title: "Disarm", detail: "The alarm is disarmed"))
    XCTAssertEqual(label(.disarmed, "it"), .init(title: "Disarma", detail: "L'allarme è disinserito"))
    XCTAssertEqual(AlarmText.symbol(of: .mode("away")), "figure.walk")
    XCTAssertEqual(AlarmText.symbol(of: .disarmed), "shield.slash")
  }

  /// The hub's own answer to a tap that changes nothing, word by word; an older hub sends no `why`.
  func testAnAnswerThatTheAlarmMovedOnEndsWhatWasCurrent() throws {
    let list = try live("home", modes: ["away", "night"])
    for (reason, outdated) in [("already-in-mode", true), ("not-disarmed", true), ("outside-schedule", false), ("refused", false)] {
      let body = #"{"reason":"refused","why":"\#(reason)"}"#
      var buttons = try XCTUnwrap(AlarmButtons(list, unlocked: { true }))
      XCTAssertFalse(buttons.isCurrentOutdated)
      let tapped = try XCTUnwrap(buttons.arms.first).identifier
      XCTAssertEqual(buttons.begin(tapped, unlocked: { true }), .send)
      buttons.finish(tapped, outcome: .failed(HubRefusal.of(status: 409, body: Data(body.utf8)).logReason))
      XCTAssertEqual(buttons.isCurrentOutdated, outdated, reason)
      XCTAssertEqual(buttons.current, .mode("home"), "it keeps its place, nothing below moves")
    }
    XCTAssertEqual(AlarmText.label(of: .disarmed, outdated: true, preferredLanguages: ["en"]), .init(title: "Disarm", detail: nil))
  }

  /// "Current" beside "Request sent" would name two modes at once. Leaving a device out does not change the mode.
  func testAnAcceptedChangeEndsWhatWasCurrent() throws {
    let list = try live("home", modes: ["away", "night"], exclude: true)
    for (role, outdated) in [(AlarmMark.Role.arm, true), (.disarm, true), (.bypassInput, false)] {
      var buttons = try XCTUnwrap(AlarmButtons(list, unlocked: { true }))
      let tapped = try XCTUnwrap(list.first { $0.action.alarm?.role == role }).identifier
      XCTAssertEqual(buttons.begin(tapped, unlocked: { true }), .send)
      XCTAssertFalse(buttons.isCurrentOutdated, "not before the hub answers")
      buttons.finish(tapped, outcome: .completed)
      XCTAssertEqual(buttons.isCurrentOutdated, outdated, role.rawValue)
      XCTAssertEqual(buttons.current, .mode("home"), "it keeps its place, nothing below moves")
    }
  }

  func testAnAnswerThatNothingChangedSaysWhy() throws {
    func phase(_ body: String) -> AlarmButtons.Phase {
      AlarmButtons.phase(for: .failed(HubRefusal.of(status: 409, body: Data(body.utf8)).logReason))
    }
    XCTAssertEqual(phase(#"{"reason":"refused","why":"already-in-mode","detail":"x"}"#), .failed(.sameMode))
    XCTAssertEqual(phase(#"{"reason":"refused","why":"not-disarmed"}"#), .failed(.notDisarmed))
    XCTAssertEqual(phase(#"{"reason":"refused","why":"outside-schedule"}"#), .failed(.outsideSchedule))
    for body in [#"{"reason":"refused"}"#, #"{"reason":"refused","why":"something new"}"#] { XCTAssertEqual(phase(body), .failed(.refused)) }
    XCTAssertEqual(phase(#"{"reason":"already-used","why":"already-in-mode"}"#), .failed(.used), "the hub's own reason first")
    let home = try disarmed()[0]
    XCTAssertEqual(
      AlarmText.status(of: home, phase: .failed(.sameMode), preferredLanguages: ["en"]), "The alarm is already in this mode. Nothing changed.")
    XCTAssertEqual(
      AlarmText.status(of: home, phase: .failed(.outsideSchedule), preferredLanguages: ["en"]),
      "Nothing was armed: this mode is outside its schedule.")
  }

  // MARK: the system's list

  func testTheDrawnButtonsLeaveTheListAndTheOthersStay() throws {
    let list = try triggered()
    func shown(_ inside: Set<String>) -> [String]? {
      ActionCategoryBuilder.actionsToShow(for: list, hidingVerdicts: false, drawnInside: inside)?.map(\.identifier)
    }
    XCTAssertEqual(shown([]), ["pk.0", "pk.1", "pk.2", "pk.3", "pk.4"])
    XCTAssertEqual(shown(["pk.0", "pk.1"]), ["pk.2", "pk.3", "pk.4"])
    // Nothing else: the list is empty, not the category's own (which still holds the alarm's buttons).
    XCTAssertEqual(ActionCategoryBuilder.actionsToShow(for: try disarmed(), hidingVerdicts: false, drawnInside: ["pk.0", "pk.1", "pk.2"]), [])
  }

  func testTheCategoryStillHoldsEveryButton() throws {
    let blob = try JSONSerialization.data(withJSONObject: ["act": [rule("d", "Disarm", alarm: ["do": "disarm"])]])
    let payload = try PushPayload.parse(userInfo: ["e": "sealed", "n": ref], language: "en") { _ in blob }
    let built = ActionCategoryBuilder.build(categoryId: "C", actions: payload.actions, hasToken: false)
    XCTAssertEqual(built.category?.actions.map(\.title), ["Disarm"])
  }

  // MARK: a tap

  func testOneTapSendsOnce() throws {
    var buttons = try XCTUnwrap(AlarmButtons(try disarmed(), unlocked: { true }))
    XCTAssertEqual(buttons.begin("pk.1", unlocked: { true }), .send)
    XCTAssertEqual(buttons.phase(of: "pk.1"), .sending)
    XCTAssertEqual(buttons.begin("pk.1", unlocked: { true }), .nothing)
    XCTAssertEqual(buttons.begin("pk.0", unlocked: { true }), .nothing, "nor another one while it is on its way")
    buttons.finish("pk.1", outcome: .completed)
    XCTAssertEqual(buttons.phase(of: "pk.1"), .sent)
    for id in ["pk.0", "pk.1", "pk.2"] { XCTAssertEqual(buttons.begin(id, unlocked: { true }), .nothing, id) }
    XCTAssertTrue(buttons.isDimmed("pk.0"))
    XCTAssertFalse(buttons.isDimmed("pk.1"), "the tapped one shows its outcome")
    XCTAssertEqual(buttons.begin("pk.9", unlocked: { true }), .nothing, "not a button of the notification")
  }

  /// The hub spends the grant before it runs: the same button again could only be refused. The others have their own.
  func testAButtonTheHubAnsweredIsNotOfferedAgain() throws {
    for reason in ["http-500-failed", "http-409-refused", "http-409-already-used", "gone", "credential-expired"] {
      var buttons = try XCTUnwrap(AlarmButtons(try disarmed(), unlocked: { true }))
      XCTAssertEqual(buttons.begin("pk.1", unlocked: { true }), .send)
      buttons.finish("pk.1", outcome: .failed(reason))
      let said = buttons.phase(of: "pk.1")
      XCTAssertEqual(buttons.begin("pk.1", unlocked: { true }), .nothing, reason)
      XCTAssertFalse(buttons.isDimmed("pk.1"), "it says why")
      XCTAssertEqual(buttons.begin("pk.0", unlocked: { true }), .send, reason)
      XCTAssertEqual(buttons.phase(of: "pk.1"), said, "and goes on saying it")
      XCTAssertEqual(buttons.tappedArm?.identifier, "pk.0", "one outcome under the modes")
    }
  }

  /// Nobody answered: the command may not have arrived. Asking again is safe, the hub runs each code once.
  func testAButtonNobodyAnsweredCanBePressedAgain() throws {
    for reason in ["network", "http-502", "http-524"] {
      var buttons = try XCTUnwrap(AlarmButtons(try disarmed(), unlocked: { true }))
      XCTAssertEqual(buttons.begin("pk.1", unlocked: { true }), .send)
      buttons.finish("pk.1", outcome: .failed(reason))
      XCTAssertEqual(buttons.phase(of: "pk.1"), .unanswered)
      XCTAssertTrue(buttons.isPressable("pk.1"), reason)
      var other = buttons
      XCTAssertEqual(other.begin("pk.0", unlocked: { true }), .send)
      XCTAssertEqual(other.phase(of: "pk.1"), .unanswered, "another button does not take its word away")
      XCTAssertEqual(buttons.begin("pk.1", unlocked: { true }), .send, reason)
      XCTAssertEqual(buttons.phase(of: "pk.1"), .sending)
      buttons.finish("pk.1", outcome: .failed("http-409-already-used"))
      XCTAssertEqual(buttons.phase(of: "pk.1"), .failed(.used), "the first one had arrived")
      XCTAssertFalse(buttons.isPressable("pk.1"))
    }
  }

  func testAButtonNobodyAnsweredGoesToTheListWhenThePhoneIsLocked() throws {
    var buttons = try XCTUnwrap(AlarmButtons(try flagged(), unlocked: { true }))
    XCTAssertEqual(buttons.begin("pk.0", unlocked: { true }), .send)
    buttons.finish("pk.0", outcome: .failed("network"))
    XCTAssertEqual(buttons.begin("pk.0", unlocked: { false }), .movedToMenu)
    XCTAssertEqual(buttons.inside, ["pk.1"], "the system asks for the unlock and it can be pressed there")
  }

  func testWhatNeverLeftThePhoneCanBeTriedAgain() throws {
    for outcome: ActionOutcome in [.failed("not-sent"), .failed("no-credentials"), .ignored("unknown-button"), .openApp] {
      var buttons = try XCTUnwrap(AlarmButtons(try disarmed(), unlocked: { true }))
      XCTAssertEqual(buttons.begin("pk.1", unlocked: { true }), .send)
      buttons.finish("pk.1", outcome: outcome)
      XCTAssertEqual(buttons.begin("pk.1", unlocked: { true }), .send, "\(outcome)")
    }
  }

  /// Only the hub's own 200 reads as success: a 409 says someone used the button, not that it worked.
  func testNoRefusalReadsAsSuccess() throws {
    var reasons = ["gone", "network", "not-sent", "no-credentials", "credential-revoked"]
    for status in 201...599 { reasons += ["http-\(status)", "http-\(status)-already-used", "http-\(status)-refused"] }
    for reason in reasons { XCTAssertNotEqual(AlarmButtons.phase(for: .failed(reason)), .sent, reason) }
    let list = try disarmed()
    for language in ["en", "it"] {
      let used = AlarmText.status(of: list[0], phase: .failed(.used), preferredLanguages: [language])
      XCTAssertEqual(used, language == "en" ? "This button was already used. Check the alarm in the app." : "Questo pulsante è già stato usato. Controlla l'allarme nell'app.")
      let failed = AlarmText.status(of: list[0], phase: .failed(.hubFailed), preferredLanguages: [language])
      XCTAssertEqual(failed, language == "en" ? "It didn't work. Open the app." : "Non ha funzionato. Apri l'app.")
    }
  }

  /// Leaving a device out does not stop the siren: the alarm can still be disarmed from the same notification.
  func testDisarmStaysPressableAfterADeviceWasExcluded() throws {
    var buttons = try XCTUnwrap(AlarmButtons(try triggered(), unlocked: { true }))
    XCTAssertEqual(buttons.begin("pk.1", unlocked: { true }), .send)
    XCTAssertTrue(buttons.isDimmed("pk.0"))
    buttons.finish("pk.1", outcome: .completed)
    XCTAssertFalse(buttons.isDimmed("pk.0"))
    XCTAssertEqual(buttons.begin("pk.1", unlocked: { true }), .nothing)
    XCTAssertEqual(buttons.begin("pk.0", unlocked: { true }), .send)
    buttons.finish("pk.0", outcome: .completed)
    XCTAssertEqual(buttons.phase(of: "pk.1"), .sent)
  }

  func testEveryOutcomeHasItsOwnPhase() {
    let cases: [(ActionOutcome, AlarmButtons.Phase)] = [
      (.completed, .sent), (.failed("network"), .unanswered), (.failed("http-502"), .unanswered),
      (.failed("http-504"), .unanswered), (.failed("http-524"), .unanswered), (.failed("http-503-unavailable"), .failed(.hubFailed)),
      (.failed("http-409-refused"), .failed(.refused)), (.failed("http-403-no-access"), .failed(.refused)),
      (.failed("http-409-already-used"), .failed(.used)), (.failed("gone"), .failed(.expired)),
      (.failed("credential-revoked"), .failed(.notAllowed)), (.failed("no-credentials"), .failed(.notAllowed)),
      (.failed("http-500"), .failed(.hubFailed)), (.ignored("unknown-button"), .failed(.notSent)), (.failed("not-sent"), .failed(.notSent)),
      (.openApp, .failed(.notSent)),
    ]
    for (outcome, phase) in cases { XCTAssertEqual(AlarmButtons.phase(for: outcome), phase, "\(outcome)") }
  }

  // MARK: a locked phone

  /// The hub flags disarm, exclude and arm anyway; arming stays free.
  private func flagged() throws -> [ButtonRecord] {
    try records([
      rule("d", "Disarm", alarm: ["do": "disarm"], locked: true), rule("a", "Arm home", alarm: ["do": "arm", "mode": "home"]),
      rule("x", "Bypass until disarm", alarm: ["do": "bypass-input"], locked: true), ["t": "SNOOZE", "v": 30],
    ])
  }

  func testAFlaggedButtonIsDrawnOnlyOnAPhoneProvenUnlocked() throws {
    let list = try flagged()
    for (unlocked, inside) in [(true, ["pk.0", "pk.1", "pk.2"]), (false, ["pk.1"])] as [(Bool, Set<String>)] {
      let buttons = try XCTUnwrap(AlarmButtons(list, unlocked: { unlocked }))
      XCTAssertEqual(buttons.inside, inside)
      let menu = try XCTUnwrap(ActionCategoryBuilder.actionsToShow(for: list, hidingVerdicts: false, drawnInside: buttons.inside))
      XCTAssertEqual(menu.count + inside.count, list.count)
      XCTAssertTrue(Set(menu.map(\.identifier)).isDisjoint(with: inside))
      for action in menu where ["pk.0", "pk.2"].contains(action.identifier) {
        XCTAssertTrue(action.options.contains(.authenticationRequired), "the system asks for the unlock")
      }
    }
    XCTAssertNil(AlarmButtons([list[0]], unlocked: { false }))
  }

  func testAPhoneLockedMeanwhileSendsNothingAndGivesTheButtonsBack() throws {
    var buttons = try XCTUnwrap(AlarmButtons(try flagged(), unlocked: { true }))
    XCTAssertEqual(buttons.begin("pk.0", unlocked: { false }), .movedToMenu)
    XCTAssertEqual(buttons.inside, ["pk.1"], "back in the system's list, with the other one the lock stops")
    XCTAssertTrue(buttons.movedToMenu)
    XCTAssertEqual(buttons.begin("pk.0", unlocked: { true }), .nothing, "it is not here any more")
    XCTAssertEqual(buttons.begin("pk.1", unlocked: { false }), .send)
    XCTAssertFalse(buttons.movedToMenu)
  }

  func testAnUnflaggedButtonDoesNotAskForTheLock() throws {
    var buttons = try XCTUnwrap(AlarmButtons(try triggered(), unlocked: { XCTFail("not asked"); return false }))
    XCTAssertEqual(buttons.begin("pk.0", unlocked: { XCTFail("not asked"); return false }), .send)
  }

  func testAnAnswerThatSaysNothingIsNotAnUnlockedPhone() {
    XCTAssertTrue(DeviceLock.isProvenUnlocked(keychainStatus: 0))
    XCTAssertTrue(DeviceLock.isProvenUnlocked(keychainStatus: -25299))
    for status: Int32 in [-25308, -25300, -34018, -50] { XCTAssertFalse(DeviceLock.isProvenUnlocked(keychainStatus: status)) }
  }

  // MARK: what is written

  func testTheWords() throws {
    let it = ["it"]
    var arms = try XCTUnwrap(AlarmButtons(try disarmed(), unlocked: { true }))
    XCTAssertEqual(AlarmText.arm(preferredLanguages: it), "Inserisci")
    XCTAssertEqual(arms.arms.map { AlarmText.label(of: $0, preferredLanguages: it).title }, ["Casa", "Fuori", "Notte"])
    XCTAssertEqual(arms.arms.map(AlarmText.symbol), ["house", "figure.walk", "moon"])
    XCTAssertEqual(arms.begin("pk.1", unlocked: { true }), .send)
    arms.finish("pk.1", outcome: .completed)
    XCTAssertEqual(AlarmText.status(of: arms.arms[1], phase: .sent, preferredLanguages: it), "Inserimento Fuori inviato")
    XCTAssertNil(AlarmText.status(of: arms.arms[1], phase: .idle, preferredLanguages: it))

    let rows = try XCTUnwrap(AlarmButtons(try triggered(), unlocked: { true })).rows
    XCTAssertEqual(AlarmText.label(of: rows[0], preferredLanguages: it), .init(title: "Disarm", detail: nil), "the hub's own title")
    XCTAssertEqual(
      AlarmText.label(of: rows[1], preferredLanguages: it), .init(title: "Escludi Garden camera", detail: "fino al disinserimento"))
    XCTAssertEqual(rows.map(AlarmText.symbol), ["shield.slash", "video.slash"])
  }

  func testWhatTheHubLeftOutFallsBackToTheTitle() throws {
    let list = try records([
      rule("a", "Arm garage", alarm: ["do": "arm", "mode": "garage"]), rule("b", "Arm", alarm: ["do": "arm"]),
      rule("x", "Bypass until disarm", alarm: ["do": "bypass-input"]), rule("y", "Arm anyway", alarm: ["do": "arm-anyway"]),
    ])
    XCTAssertEqual(list.map { AlarmText.label(of: $0, preferredLanguages: ["en"]).title }, ["Arm garage", "Arm", "Bypass until disarm", "Arm anyway"])
    XCTAssertEqual(list.map { AlarmText.label(of: $0, preferredLanguages: ["en"]).detail }, [nil, nil, nil, nil])
    XCTAssertEqual(list.map(AlarmText.symbol), ["shield", "shield", "eye.slash", "shield"])
  }

  func testEveryWordExistsInBothLanguages() throws {
    let all = try disarmed() + triggered().prefix(2) + records([
      rule("y", "Arm anyway", alarm: ["do": "arm-anyway"]), rule("v", "Arm vacation", alarm: ["do": "arm", "mode": "vacation"]),
      rule("w", "Arm custom", alarm: ["do": "arm", "mode": "custom_bypass"]),
    ])
    let phases: [AlarmButtons.Phase] = [.sending, .sent, .unanswered] + AlarmButtons.Failure.allCases.map(AlarmButtons.Phase.failed)
    for language in ["en", "it"] {
      for record in all {
        for phase in phases {
          let text = try XCTUnwrap(AlarmText.status(of: record, phase: phase, preferredLanguages: [language]))
          XCTAssertFalse(text.isEmpty || text.hasPrefix("alarm.") || text.contains("{{"), text)
        }
        XCTAssertFalse(AlarmText.label(of: record, preferredLanguages: [language]).title.hasPrefix("alarm."))
      }
    }
  }

  // MARK: the height

  func testThePictureGivesUpHeightSoTheButtonsStayInView() {
    XCTAssertEqual(ContentSizing.pictureHeight(202, others: 200, room: 500), 202, "there is room")
    XCTAssertEqual(ContentSizing.pictureHeight(202, others: 350, room: 500), 150)
    XCTAssertEqual(ContentSizing.pictureHeight(202, others: 600, room: 500), ContentSizing.minPictureHeight, "never gone")
    XCTAssertEqual(ContentSizing.pictureHeight(96, others: 600, room: 500), 96, "a low one is not enlarged")
  }

  // MARK: the extension, which no spec runs

  private func code(_ file: String) throws -> String {
    let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    return try String(contentsOf: root.appendingPathComponent(file), encoding: .utf8)
      .split(separator: "\n").filter { !$0.trimmingCharacters(in: .whitespaces).hasPrefix("//") }
      .joined(separator: " ").split(whereSeparator: \.isWhitespace).joined(separator: " ")
  }

  func testVoiceOverIsToldWhichModeIsCurrent() throws {
    let view = try code("ContentExtension/AlarmButtonsView.swift")
    XCTAssertTrue(view.contains(
      ".accessibilityElement(children: .ignore) .accessibilityLabel(label.title) .accessibilityValue(label.detail ?? \"\") .accessibilityAddTraits(buttons.isCurrentOutdated ? [] : .isSelected)"))
    XCTAssertEqual(view.components(separatedBy: "Button {").count, 2, "one place to press: `pressable`")
    XCTAssertEqual(view.components(separatedBy: "onTap(record.identifier)").count, 2)
  }

  func testTheExtensionGivesThePanelTheRealPhone() throws {
    let controller = try code("ContentExtension/NotificationViewController.swift")
    for wiring in [
      "stack.addArrangedSubview(alarmSlot)", "drawnInside: alarmPanel.inside",
      "alarmPanel.show(ButtonRecord.decode(userInfo: pushUserInfo), delivery: ActionExecutor.notificationId(pushUserInfo))",
      "alarmSlot.show(alarmPanel.drawn, in: self) if alarmPanel.inside != listedWithout { applyButtons() } refreshSize()",
      "unlocked: { [log] in DeviceLockProbe.isProvenUnlocked(log: log) }", "hold: { FinishingTime.hold { ProcessInfo.processInfo.performExpiringActivity(withReason: \"alarm-button\", using: $0) } }",
      "executor.respond(actionIdentifier: id, userInfo: self.pushUserInfo, requestIdentifier: self.notificationID, completion: answer)",
      "alarmSlot.onTap = { [weak self] in self?.alarmPanel.tap($0) }",
      "alarmSlot.onPlaced = { [weak self] in self?.alarmPanel.placed(top: Double($0), height: Double($1)) }",
    ] { XCTAssertTrue(controller.contains(wiring), wiring) }
    let slot = try code("ContentExtension/AlarmSlot.swift")
    for wiring in [
      "return superview != nil", "override var center: CGPoint { didSet { placed() } }", "override var bounds: CGRect { didSet { placed() } }",
    ] { XCTAssertTrue(slot.contains(wiring), wiring) }
  }
}
