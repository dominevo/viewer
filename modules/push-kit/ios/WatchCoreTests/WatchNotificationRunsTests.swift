import XCTest

@testable import PushKitCore
@testable import WatchCore

private final class RecordingHTTP: HTTPSending {
  private(set) var requests: [URLRequest] = []
  var status = 200
  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    requests.append(request)
    return HTTPResponse(status: status, body: Data(#"{"ok":true}"#.utf8))
  }
}

/// planning#1557: the watch's mute group, on the notification's page and in the long look.
final class WatchNotificationRunsTests: XCTestCase {
  private func mute(_ id: String, _ minutes: Int) -> ButtonRecord {
    ButtonRecord(identifier: id, action: ActionModel(type: .snooze, value: nil, title: "Mute", typed: true, minutes: minutes))
  }
  private let postpone = ButtonRecord(
    identifier: "pk.9", action: ActionModel(type: .postpone, value: nil, title: "Postpone", typed: true, minutes: 60))

  private func info(_ durations: Int = 2, access: Bool = true, delivery: String = "dlv_AbCdEfGhIjKlMnOpQrStUv") -> [AnyHashable: Any] {
    var buttons: [[String: Any]] = [["id": "pk.0", "type": "RULE", "title": "Answer", "rule": "a"]]
    for index in 1...durations {
      buttons.append(["id": "pk.\(index)", "type": "SNOOZE", "title": "Mute \(index * 30) min", "typed": true, "minutes": index * 30])
    }
    buttons.append(["id": "pk.8", "type": "BACKGROUND_CALL", "title": "Mute this subject", "value": "POST::https://hub.example.test/x"])
    var info: [AnyHashable: Any] = ["n": delivery, PushKitUserInfo.buttons: buttons]
    if access {
      info[PushKitUserInfo.hub] = "https://hub.example.test"
      info[PushKitUserInfo.capability] = "AbC"
    }
    return info
  }

  private func plan(
    _ given: [String], _ userInfo: [AnyHashable: Any], previous: WatchLongLookButtons? = nil, missed: Bool = false, request: String = "r1"
  ) -> WatchLongLookButtons {
    WatchLongLookButtons.plan(given: given, previous: previous, request: request, userInfo: userInfo, missed: missed)
  }

  // MARK: when an accepted mute closes

  func testAnAcceptedMuteWaitsForTheActionsStillRunning() {
    for other in [postpone, mute("pk.2", 120)] {
      var runs = WatchNotificationRuns()
      XCTAssertTrue(runs.begin(other.identifier))
      XCTAssertTrue(runs.begin("pk.1"))
      runs.finish(mute("pk.1", 30), outcome: .completed)
      XCTAssertFalse(runs.closes(liveUp: false, confirming: false), "what becomes of the other one is still to be seen")
      runs.finish(other, outcome: .completed)
      XCTAssertTrue(runs.closes(liveUp: false, confirming: false))
    }
  }

  func testAFailureAfterAnAcceptedMuteStaysInSight() {
    var runs = WatchNotificationRuns()
    _ = runs.begin("pk.9")
    runs.finish(mute("pk.1", 30), outcome: .completed)
    runs.finish(postpone, outcome: .failed("network"))
    XCTAssertFalse(runs.closes(liveUp: false, confirming: false))
    XCTAssertEqual(runs.phase(of: "pk.9"), .unanswered)
  }

  func testOnlyAnAcceptedMuteCloses() {
    for outcome in [ActionOutcome.failed("network"), .failed("http-403"), .failed("rejected-expired"), .ignored("hub-access-required")] {
      var runs = WatchNotificationRuns()
      runs.finish(mute("pk.1", 30), outcome: outcome)
      XCTAssertFalse(runs.closes(liveUp: false, confirming: false))
      XCTAssertNotEqual(runs.phase(of: "pk.1"), .sent)
      XCTAssertTrue(runs.begin("pk.1"), "tappable again")
      XCTAssertFalse(runs.begin("pk.1"), "one request at a time")
      runs.finish(mute("pk.1", 30), outcome: .completed)
      XCTAssertTrue(runs.closes(liveUp: false, confirming: false))
    }
    var other = WatchNotificationRuns()
    other.finish(postpone, outcome: .completed)
    XCTAssertFalse(other.closes(liveUp: false, confirming: false), "any other action leaves it open, as before")
  }

  func testTheLiveViewAndAConfirmationHoldTheClosing() {
    var runs = WatchNotificationRuns()
    runs.finish(mute("pk.1", 30), outcome: .completed)
    XCTAssertFalse(runs.closes(liveUp: true, confirming: false))
    XCTAssertFalse(runs.closes(liveUp: false, confirming: true))
    XCTAssertTrue(runs.closes(liveUp: false, confirming: false))
  }

  /// As in the system's list, where every tap closes the long look: there is nothing left to show.
  func testAnAcceptedDeleteOfTheHubClosesToo() {
    let delete = ButtonRecord(identifier: "pk.5", action: ActionModel(type: .delete, value: nil, title: "Delete", typed: true))
    var runs = WatchNotificationRuns()
    runs.finish(delete, outcome: .failed("network"))
    XCTAssertFalse(runs.closes(liveUp: false, confirming: false))
    runs.finish(delete, outcome: .completed)
    XCTAssertTrue(runs.closes(liveUp: false, confirming: false))
  }

  func testTheClosedMuteShowsWhatItsDurationsAreDoing() {
    let buttons = [mute("pk.1", 30), mute("pk.2", 120), postpone]
    var runs = WatchNotificationRuns()
    XCTAssertEqual(runs.mutePhase(of: buttons), .idle)
    runs.finish(postpone, outcome: .failed("network"))
    XCTAssertEqual(runs.mutePhase(of: buttons), .idle, "another button's failure is not the mute's")
    runs.finish(buttons[0], outcome: .failed("network"))
    XCTAssertEqual(runs.mutePhase(of: buttons), .unanswered)
    _ = runs.begin("pk.2")
    XCTAssertEqual(runs.mutePhase(of: buttons), .sending)
  }

  // MARK: the long look's buttons

  private let system = ["pk.0", "pk.1", "pk.2", "pk.8"]

  func testTheDurationsMoveToTheBodyOnlyWhenTheWatchCanSendThem() {
    let grouped = plan(system, info())
    XCTAssertEqual(grouped.shown, ["pk.0"], "the signed call needs nothing but its address")
    XCTAssertEqual(grouped.actions.map(\.identifier), ["pk.8"])
    XCTAssertEqual(grouped.durations.map(\.identifier), ["pk.1", "pk.2"])
    for plain in [plan(system, info(access: false)), plan(system, info(delivery: "not-a-delivery"))] {
      XCTAssertEqual(plain.shown, ["pk.0", "pk.1", "pk.2"])
      XCTAssertTrue(plain.durations.isEmpty)
    }
    let missed = plan(system, info(), missed: true)
    XCTAssertEqual(missed.shown, ["pk.8"], "a missed one drops the answer only")
    XCTAssertEqual(missed.durations, grouped.durations)
    XCTAssertTrue(missed.actions.isEmpty)
  }

  /// The category holds one "Mute" (`MuteGroup.groupsCategory`): the durations come from the notification itself.
  func testTheOneMuteOfTheSystemLeavesItsListAndTheDurationsAreInTheBody() {
    let list = ["pk.0", MuteGroup.openId, "pk.8"]
    let grouped = plan(list, info())
    XCTAssertEqual(grouped.shown, ["pk.0"])
    XCTAssertEqual(grouped.durations.map(\.identifier), ["pk.1", "pk.2"])
    XCTAssertEqual(plan(grouped.shown, info(), previous: grouped), grouped, "a second delivery")
  }

  func testMuteStaysToOpenThePageOnlyWhenTheBodyCannotDrawTheDurations() {
    let list = ["pk.0", MuteGroup.openId, "pk.8"]
    let plain = plan(list, info(access: false))
    XCTAssertEqual(plain.shown, ["pk.0", MuteGroup.openId])
    XCTAssertTrue(plain.durations.isEmpty)
    // The category of another notification: this one has nothing to mute.
    XCTAssertEqual(plan(list, ["n": "dlv_AbCdEfGhIjKlMnOpQrStUv"]).shown, ["pk.0", "pk.8"])
    // Its one duration is in the body, under its own name.
    XCTAssertEqual(plan(["pk.1", MuteGroup.openId], info(1)).shown, [])
  }

  /// The hub takes a mute for an hour at least, a delivery is missed after minutes.
  func testAMissedNotificationWithOneMuteInTheCategoryStillHasItsDurations() {
    let look = plan(["pk.0", MuteGroup.openId, "pk.8"], info(), missed: true)
    XCTAssertEqual(look.shown, ["pk.8"])
    XCTAssertEqual(look.durations.map(\.identifier), ["pk.1", "pk.2"])
    let page = WatchNotificationOpen.split(ButtonRecord.decode(userInfo: info()), missed: true, hasAccess: true).run
    XCTAssertEqual(page, look.durations)
    XCTAssertEqual(MuteGroup.entries(for: page, choosing: false), [.open])
  }

  func testASingleDurationIsInTheBodyUnderItsOwnName() {
    let one = plan(["pk.0", "pk.1", "pk.8"], info(1))
    XCTAssertEqual(one.shown, ["pk.0"])
    XCTAssertEqual(one.durations.map(\.identifier), ["pk.1"])
    XCTAssertEqual(WatchActionGrid.second(one.body, choosing: false, review: false), [.button(one.durations[0])])
  }

  /// Only the system can ask for the unlock, so the body never offers such a duration.
  func testADurationThatNeedsAnUnlockStaysASystemButton() throws {
    func locked(_ ids: Set<String>) throws -> [AnyHashable: Any] {
      var userInfo = info(3)
      let buttons = try XCTUnwrap(userInfo[PushKitUserInfo.buttons] as? [[String: Any]])
      userInfo[PushKitUserInfo.buttons] = buttons.map { button in
        ids.contains(button["id"] as? String ?? "") ? button.merging(["authenticationRequired": true]) { $1 } : button
      }
      return userInfo
    }
    let given = ["pk.0", "pk.1", "pk.2", "pk.3", "pk.8"]
    let one = plan(given, try locked(["pk.2"]))
    XCTAssertEqual(one.shown, ["pk.0", "pk.2"])
    XCTAssertEqual(one.durations.map(\.identifier), ["pk.1", "pk.3"])
    let all = plan(given, try locked(["pk.1", "pk.2", "pk.3"]))
    XCTAssertEqual(all.shown, ["pk.0", "pk.1", "pk.2", "pk.3"])
    XCTAssertTrue(all.durations.isEmpty)
    let call = plan(given, try locked(["pk.8"]))
    XCTAssertEqual(call.shown, ["pk.0", "pk.8"], "nor any other button that is no rule's")
    XCTAssertTrue(call.actions.isEmpty)
  }

  /// Every duration is a system button or in the body, whatever happens between two deliveries.
  func testASecondDeliveryLosesNoDuration() {
    let first = plan(system, info())
    XCTAssertEqual(plan(first.shown, info(), previous: first), first, "found with the list we set")
    XCTAssertEqual(plan(system, info(), previous: first), first, "found with the system's list")
    // Now missed they stay in the body; without the capability they go back to the system.
    let missed = plan(first.shown, info(), previous: first, missed: true)
    XCTAssertEqual(missed.shown, ["pk.8"])
    XCTAssertEqual(missed.durations, first.durations)
    XCTAssertEqual(plan(missed.shown, info(), previous: missed), first)
    XCTAssertEqual(plan(first.shown, info(access: false), previous: first).shown, ["pk.0", "pk.1", "pk.2"])
    // Another notification never inherits this one's list; its durations are its own.
    let other = plan(first.shown, info(), previous: first, request: "r2")
    XCTAssertEqual(other.all, first.shown)
    XCTAssertEqual(other.durations.map(\.identifier), ["pk.1", "pk.2"])
  }

  // MARK: the request

  func testOnlyAnAcceptedMuteLeavesTheWatchsList() async {
    func removed(_ button: ButtonRecord, status: Int = 200, delivered: String? = "r1") async -> [String] {
      let http = RecordingHTTP()
      http.status = status
      var ids: [String] = []
      _ = await WatchNotificationRuns.run(button, userInfo: info(), http: http, delivered: delivered) { ids += $0 }
      return ids
    }
    let accepted = await removed(mute("pk.1", 30))
    let refused = await removed(mute("pk.1", 30), status: 403)
    let other = await removed(postpone)
    let page = await removed(mute("pk.1", 30), delivered: nil)
    XCTAssertEqual([accepted, refused, other, page], [["r1"], [], [], []])
  }

  // MARK: the time to finish

  /// The system's side: the block on a queue of its own, `returned` once it has given the time back.
  private func asking(_ returned: XCTestExpectation) -> WatchFinishingTime.Ask {
    { block in
      DispatchQueue.global().async {
        block(false)
        returned.fulfill()
      }
    }
  }

  func testTheTimeIsHeldUntilTheRequestEndsWhateverItsOutcome() async {
    for status in [200, 500] {
      let (early, returned) = (expectation(description: "held"), expectation(description: "given back"))
      early.isInverted = true
      let http = RecordingHTTP()
      http.status = status
      let outcome = await WatchFinishingTime.hold(
        ask: { block in
          DispatchQueue.global().async {
            block(false)
            early.fulfill()
            returned.fulfill()
          }
        },
        work: {
          await self.fulfillment(of: [early], timeout: 0.2)
          return await WatchNotificationRuns.run(self.mute("pk.1", 30), userInfo: self.info(), http: http)
        })
      XCTAssertEqual(outcome, status == 200 ? .completed : .failed("http-500"))
      await fulfillment(of: [returned], timeout: 5)
    }
  }

  func testTheTimeIsGivenBackWhenItRunsOutAndTheWorkGoesOn() async {
    let returned = expectation(description: "given back")
    let ask = asking(returned)
    let finished = await WatchFinishingTime.hold(
      ask: { block in
        ask(block)
        DispatchQueue.global().async { block(true) }
      },
      work: {
        await self.fulfillment(of: [returned], timeout: 5)
        return true
      })
    XCTAssertTrue(finished)
  }

  func testWithNoTimeAtAllTheRequestIsStillSent() async {
    let http = RecordingHTTP()
    let outcome = await WatchFinishingTime.hold(
      ask: { $0(true) }, work: { await WatchNotificationRuns.run(self.mute("pk.1", 30), userInfo: self.info(), http: http) })
    XCTAssertEqual(outcome, .completed)
    XCTAssertEqual(http.requests.count, 1)
  }

  func testTheLongLookAndThePageSendWhatThePhoneSends() async throws {
    let userInfo = info()
    let page = WatchNotificationOpen.split(ButtonRecord.decode(userInfo: userInfo), missed: false, hasAccess: true).run
      .filter { MuteGroup.isDuration($0.action) }
    let look = plan(system, userInfo).durations
    XCTAssertEqual(look.map(\.identifier), ["pk.1", "pk.2"])
    XCTAssertEqual(page, look)
    for (index, minutes) in [(0, 30), (1, 60)] {
      let (fromPage, fromLook, phone) = (RecordingHTTP(), RecordingHTTP(), RecordingHTTP())
      let pageOutcome = await WatchNotificationRuns.run(page[index], userInfo: userInfo, http: fromPage)
      let lookOutcome = await WatchNotificationRuns.run(look[index], userInfo: userInfo, http: fromLook)
      let phoneOutcome = await ActionExecutor(intents: nil, http: phone, credentials: nil)
        .outcome(actionIdentifier: look[index].identifier, userInfo: userInfo)
      XCTAssertEqual([pageOutcome, lookOutcome, phoneOutcome], [.completed, .completed, .completed])
      for http in [fromPage, fromLook, phone] {
        XCTAssertEqual(http.requests.count, 1)
        let request = try XCTUnwrap(http.requests.first)
        XCTAssertEqual(request.url?.absoluteString, "https://hub.example.test/addon/provider-personal-devices/action")
        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertEqual(request.allHTTPHeaderFields, ["Content-Type": "application/json"])
        let body = try XCTUnwrap(try JSONSerialization.jsonObject(with: XCTUnwrap(request.httpBody)) as? NSDictionary)
        XCTAssertEqual(body, ["n": "dlv_AbCdEfGhIjKlMnOpQrStUv", "k": "AbC", "t": "SNOOZE", "v": minutes] as NSDictionary)
      }
    }
  }
}
