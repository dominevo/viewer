import UserNotifications
import XCTest

@testable import PushKitCore

/// The mute durations behind one "Mute" button (planning#1557). Only the list changes: what a duration sends and how the
/// notification ends are compared here with the plain category button, which is the list as it was.
final class MuteGroupTests: XCTestCase {
  private let snooze30: [String: Any] = ["t": "SNOOZE", "v": 30]
  private let snooze120: [String: Any] = ["t": "SNOOZE", "v": 120]
  private let link: [String: Any] = ["t": 5, "v": "POST::https://hub.example.test/x?sig=1", "title": "Mute this subject"]

  /// The notification as the service extension leaves it, and the category it registered.
  private func notification(_ acts: [[String: Any]], language: String = "en", grouped: Bool = false) throws -> (
    userInfo: [AnyHashable: Any], category: [UNNotificationAction]
  ) {
    let blob = try JSONSerialization.data(withJSONObject: ["act": acts])
    let payload = try PushPayload.parse(userInfo: ["e": "sealed", "n": "dlv_AbCdEfGhIjKlMnOpQrStUv"], language: language) { _ in blob }
    let built = ActionCategoryBuilder.build(categoryId: "C", actions: payload.actions, hasToken: false, hasHubAccess: true, groupsMutes: grouped)
    let userInfo: [AnyHashable: Any] = [
      "n": "dlv_AbCdEfGhIjKlMnOpQrStUv", PushKitUserInfo.hub: "https://hub.example.test", PushKitUserInfo.capability: "AbC",
      PushKitUserInfo.buttons: ActionCategoryBuilder.userInfoValue(for: built.buttons),
    ]
    return (userInfo, try XCTUnwrap(built.category).actions)
  }

  private func shown(_ userInfo: [AnyHashable: Any], choosing: Bool, hidingVerdicts: Bool = false) -> [UNNotificationAction] {
    ActionCategoryBuilder.actionsToShow(
      for: ButtonRecord.decode(userInfo: userInfo), hidingVerdicts: hidingVerdicts, choosingMute: choosing) ?? []
  }

  // MARK: the list

  func testTheDurationsBecomeOneButtonAtThePlaceOfTheFirst() throws {
    let it = try notification([["t": "MARK_AS_READ"], snooze30, ["t": "POSTPONE", "v": 60], snooze120, link, ["t": "DELETE"]])
    let closed = shown(it.userInfo, choosing: false)
    XCTAssertEqual(closed.map(\.identifier), ["pk.0", MuteGroup.openId, "pk.2", "pk.4", "pk.5"])
    XCTAssertEqual(closed[1].title, MuteGroup.title(.open))
    XCTAssertEqual(closed[1].options, [])
  }

  func testOpenShowsTheDurationsAsTheyWereThenBack() throws {
    let it = try notification([["t": "MARK_AS_READ"], snooze30, link, snooze120])
    let open = shown(it.userInfo, choosing: true)
    XCTAssertEqual(open.map(\.identifier), ["pk.1", "pk.3", MuteGroup.backId])
    for duration in open.dropLast() {
      let before = try XCTUnwrap(it.category.first { $0.identifier == duration.identifier })
      XCTAssertEqual(duration, before, "same title, options and icon as the plain button")
    }
  }

  func testASingleDurationIsTheButtonItWas() throws {
    let it = try notification([["t": "MARK_AS_READ"], snooze30, link])
    for choosing in [false, true] { XCTAssertEqual(shown(it.userInfo, choosing: choosing), it.category) }
  }

  func testWithoutATypedDurationTheListIsTheOneOfBefore() throws {
    let it = try notification([link, ["t": "POSTPONE", "v": 60], ["t": "DELETE"]])
    for choosing in [false, true] { XCTAssertEqual(shown(it.userInfo, choosing: choosing), it.category) }
  }

  func testHidingTheVerdictsKeepsTheGroupAndItsState() {
    let verdict = ButtonRecord(identifier: "pk.0", action: ActionModel(type: .rule, value: nil, title: "Correct", ruleCode: "c", verdict: true))
    let mute = ButtonRecord(identifier: "pk.1", action: ActionModel(type: .snooze, value: nil, title: "Mute 30 min", typed: true, minutes: 30))
    let longer = ButtonRecord(identifier: "pk.2", action: ActionModel(type: .snooze, value: nil, title: "Mute 2 h", typed: true, minutes: 120))
    func ids(_ choosing: Bool) -> [String]? {
      ActionCategoryBuilder.actionsToShow(for: [verdict, mute, longer], hidingVerdicts: true, choosingMute: choosing)?.map(\.identifier)
    }
    XCTAssertEqual(ids(false), [MuteGroup.openId])
    XCTAssertEqual(ids(true), ["pk.1", "pk.2", MuteGroup.backId])
  }

  func testTheWordsAreInBothLanguages() {
    XCTAssertEqual(MuteGroup.title(.open, preferredLanguages: ["en"]), "Mute")
    XCTAssertEqual(MuteGroup.title(.open, preferredLanguages: ["it-IT"]), "Silenzia")
    XCTAssertEqual(MuteGroup.title(.back, preferredLanguages: ["en"]), "Back")
    XCTAssertEqual(MuteGroup.title(.back, preferredLanguages: ["it-IT"]), "Indietro")
  }

  // MARK: the system's category

  /// The list the system draws before our view runs is the one our view then sets, so nothing changes under the finger.
  func testTheCategoryHoldsOneMuteWhereTheDurationsWere() throws {
    let acts: [[String: Any]] = [["t": "MARK_AS_READ"], snooze30, ["t": "POSTPONE", "v": 60], snooze120, link]
    let (plain, grouped) = (try notification(acts), try notification(acts, grouped: true))
    let ours = shown(grouped.userInfo, choosing: false)
    XCTAssertEqual(grouped.category.map(\.identifier), ["pk.0", MuteGroup.openId, "pk.2", "pk.4"])
    XCTAssertEqual(grouped.category.map(\.identifier), ours.map(\.identifier))
    XCTAssertEqual(grouped.category.map(\.title), ours.map(\.title))
    XCTAssertEqual(grouped.category.map(\.icon), ours.map(\.icon))
    XCTAssertEqual(grouped.category[1].options, .foreground, "where no view of ours runs it opens the app")
    XCTAssertEqual(
      ButtonRecord.decode(userInfo: grouped.userInfo), ButtonRecord.decode(userInfo: plain.userInfo),
      "the notification keeps every duration under the identifier it had")
    XCTAssertEqual(plain.category.map(\.identifier), ["pk.0", "pk.1", "pk.2", "pk.3", "pk.4"])
  }

  func testTheCategoryKeepsASingleDurationAndOnesThatNeedAnUnlock() throws {
    XCTAssertEqual(try notification([snooze30, link], grouped: true).category.map(\.identifier), ["pk.0", "pk.1"])
    let durations = [30, 120].map {
      ActionModel(type: .snooze, value: nil, title: "Mute \($0)", authenticationRequired: $0 == 120, typed: true, minutes: $0)
    }
    let built = ActionCategoryBuilder.build(categoryId: "C", actions: durations, hasToken: false, hasHubAccess: true, groupsMutes: true)
    XCTAssertEqual(built.category?.actions.map(\.identifier), ["pk.0", "pk.1"], "only the system can ask for the unlock")
  }

  func testTheCategoryGroupsOnlyWhatTheWatchCanSendAndDraw() throws {
    let userInfo = try notification([snooze30, snooze120]).userInfo
    XCTAssertTrue(MuteGroup.groupsCategory(userInfo: userInfo, watchDraws: true))
    XCTAssertFalse(MuteGroup.groupsCategory(userInfo: userInfo, watchDraws: false))
    XCTAssertFalse(MuteGroup.groupsCategory(userInfo: userInfo.filter { $0.key as? String != PushKitUserInfo.capability }, watchDraws: true))
    XCTAssertFalse(MuteGroup.groupsCategory(userInfo: userInfo.merging(["n": "not-a-delivery"]) { $1 }, watchDraws: true))
  }

  func testWhatIsNotKnownOfTheWatchCountsAsNotDrawing() throws {
    let suite = "mute-watch-\(UUID().uuidString)"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let fact = WatchMuteFact(defaults: defaults, servicePrefix: "p")
    let now = Date(timeIntervalSince1970: 1_000_000)
    XCTAssertFalse(fact.watchDraws(now: now), "never written")
    fact.record(paired: false, installed: false, report: [:], at: now)
    XCTAssertTrue(fact.watchDraws(now: now), "no watch to lose them")
    XCTAssertTrue(fact.watchDraws(now: now.addingTimeInterval(23 * 3600)))
    XCTAssertFalse(fact.watchDraws(now: now.addingTimeInterval(25 * 3600)), "one may have been paired since")
    fact.record(paired: true, installed: false, report: [:], at: now)
    XCTAssertFalse(fact.watchDraws(now: now), "a watch without our app")
    fact.record(paired: true, installed: true, report: ["kind": "watch-pair-state"], at: now)
    XCTAssertFalse(fact.watchDraws(now: now), "an app that does not say it, an older one")
    fact.record(paired: true, installed: true, report: [WatchMuteFact.reportKey: true], at: now)
    XCTAssertTrue(fact.watchDraws(now: now))
    XCTAssertTrue(fact.watchDraws(now: now.addingTimeInterval(6.9 * 24 * 3600)))
    XCTAssertFalse(fact.watchDraws(now: now.addingTimeInterval(7.1 * 24 * 3600)), "too old to be known")
  }

  func testMuteOpensTheNotificationWhereNoViewOfOursRuns() async throws {
    var it = try notification([snooze30, snooze120], grouped: true).userInfo
    it[PushKitUserInfo.tapURL] = "dominevo://event/1"
    let suite = "mute-open-\(UUID().uuidString)"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let (http, store) = (BodyHTTP(), PendingIntentStore(defaults: defaults, servicePrefix: "p"))
    let outcome = await ActionExecutor(intents: store, http: http, credentials: nil)
      .outcome(actionIdentifier: MuteGroup.openId, userInfo: it, requestIdentifier: "REQ")
    XCTAssertEqual(outcome, .openApp)
    XCTAssertEqual(store.peek(now: Date())?.url, "dominevo://event/1")
    XCTAssertEqual(store.peek(now: Date())?.requestIdentifier, "REQ")
    XCTAssertTrue(http.requests.isEmpty, "nothing is muted by opening")
  }

  // MARK: the taps

  func testOnlyTheGroupsOwnButtonsStayInTheNotification() {
    XCTAssertEqual(MuteGroup.choosing(afterTap: MuteGroup.openId), true)
    XCTAssertEqual(MuteGroup.choosing(afterTap: MuteGroup.backId), false)
    for other in ["pk.0", "pk.1", UNNotificationDefaultActionIdentifier, UNNotificationDismissActionIdentifier] {
      XCTAssertNil(MuteGroup.choosing(afterTap: other), "\(other) goes to the executor as before")
    }
  }

  func testOnlyAnOpeningGoesOnToTheApp() {
    XCTAssertEqual(ActionOutcome.openApp.tapEnd, .closeAndForward)
    XCTAssertEqual(ActionOutcome.ignored("dismissed").tapEnd, .close)
  }

  /// The tap on a duration of the open group against the tap on the plain button: the same request, the same outcome.
  func testADurationSendsAndEndsAsThePlainButtonDid() async throws {
    let it = try notification([snooze30, link, snooze120])
    let answers: [(Int, String, Error?)] = [
      (200, #"{"ok":true}"#, nil), (200, #"{"ok":false,"reason":"expired"}"#, nil), (403, "", nil), (429, "", nil),
      (200, "", URLError(.notConnectedToInternet)),
    ]
    let expected: [ActionOutcome] = [
      .completed, .failed("rejected-expired"), .failed("http-403"), .failed("network"), .failed("network"),
    ]
    for ((status, body, failure), outcome) in zip(answers, expected) {
      for (index, minutes) in [(0, 30), (1, 120)] {
        let http = BodyHTTP()
        http.status = status
        http.body = Data(body.utf8)
        http.failure = failure
        let grouped = shown(it.userInfo, choosing: true)[index].identifier
        let executor = ActionExecutor(intents: nil, http: http, credentials: nil)
        let got = await executor.outcome(actionIdentifier: grouped, userInfo: it.userInfo)
        XCTAssertEqual(got, outcome)
        XCTAssertEqual(got.tapEnd, .close, "choosing a duration closes the notification, as the plain button did")
        XCTAssertEqual(http.requests.count, 1)
        let request = try XCTUnwrap(http.requests.first)
        XCTAssertEqual(request.url?.absoluteString, "https://hub.example.test/addon/provider-personal-devices/action")
        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
        let sent = try XCTUnwrap(try JSONSerialization.jsonObject(with: XCTUnwrap(request.httpBody)) as? NSDictionary)
        XCTAssertEqual(sent, ["n": "dlv_AbCdEfGhIjKlMnOpQrStUv", "k": "AbC", "t": "SNOOZE", "v": minutes] as NSDictionary)
      }
    }
  }
}
