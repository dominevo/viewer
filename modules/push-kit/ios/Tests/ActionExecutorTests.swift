import UserNotifications
import XCTest

@testable import PushKitCore

/// Records what happened and in which order, across threads.
final class EventLog {
  private let lock = NSLock()
  private var items: [String] = []
  func add(_ event: String) {
    lock.lock()
    items.append(event)
    lock.unlock()
  }
  var events: [String] {
    lock.lock()
    defer { lock.unlock() }
    return items
  }
}

final class FakeHTTP: HTTPSending {
  let log: EventLog
  var status = 204
  var failure: Error?
  var delayNanoseconds: UInt64 = 150_000_000
  private(set) var requests: [URLRequest] = []

  init(log: EventLog) { self.log = log }

  func send(_ request: URLRequest) async throws -> Int {
    requests.append(request)
    log.add("http-start")
    try? await Task.sleep(nanoseconds: delayNanoseconds)
    log.add("http-end")
    if let failure = failure { throw failure }
    return status
  }
}

final class ActionExecutorTests: XCTestCase {
  private var defaults: UserDefaults!
  private var intents: PendingIntentStore!
  private let signed = "POST::http://[::1]:8080/api/act?sig=abc"

  override func setUp() {
    defaults = UserDefaults(suiteName: "push-kit-tests-\(UUID().uuidString)")
    intents = PendingIntentStore(defaults: defaults, servicePrefix: "pk-test")
  }

  private func userInfo(_ actions: [ActionModel], tap: String? = nil) -> [AnyHashable: Any] {
    let built = ActionCategoryBuilder.build(categoryId: "C", actions: actions, hasToken: true)
    var info: [AnyHashable: Any] = [
      "nid": "11111111222233334444555555555555",
      PushKitUserInfo.buttons: ActionCategoryBuilder.userInfoValue(for: built.buttons),
    ]
    if let tap = tap { info[PushKitUserInfo.tapURL] = tap }
    return info
  }

  private func call(auth: Bool = false) -> ActionModel {
    ActionModel(type: .backgroundCall, value: signed, title: "Silence", authenticationRequired: auth)
  }

  private func respond(_ executor: ActionExecutor, _ id: String, _ info: [AnyHashable: Any], log: EventLog)
    -> ActionOutcome?
  {
    let done = expectation(description: "completion")
    var result: ActionOutcome?
    executor.respond(actionIdentifier: id, userInfo: info) { outcome in
      log.add("completion")
      result = outcome
      done.fulfill()
    }
    wait(for: [done], timeout: 5)
    return result
  }

  // MARK: ordering

  func testCompletionRunsOnlyAfterTheBackgroundCallFinished() {
    let log = EventLog()
    let http = FakeHTTP(log: log)
    let executor = ActionExecutor(intents: intents, http: http, credentials: nil)
    let outcome = respond(executor, "pk.0", userInfo([call()]), log: log)
    XCTAssertEqual(log.events, ["http-start", "http-end", "completion"])
    XCTAssertEqual(outcome, .completed)
  }

  func testAFailedCallStillCompletesAfterTheRequestAndSaysSo() {
    let log = EventLog()
    let http = FakeHTTP(log: log)
    http.status = 500
    let executor = ActionExecutor(intents: intents, http: http, credentials: nil)
    XCTAssertEqual(respond(executor, "pk.0", userInfo([call()]), log: log), .failed("http-500"))
    XCTAssertEqual(log.events, ["http-start", "http-end", "completion"])

    let thrown = EventLog()
    let broken = FakeHTTP(log: thrown)
    broken.failure = URLError(.notConnectedToInternet)
    let again = ActionExecutor(intents: intents, http: broken, credentials: nil)
    XCTAssertEqual(respond(again, "pk.0", userInfo([call()]), log: thrown), .failed("network"))
    XCTAssertEqual(thrown.events, ["http-start", "http-end", "completion"])
  }

  func testBackgroundCallIsTheSignedRequestAndNothingElse() {
    let log = EventLog()
    let http = FakeHTTP(log: log)
    let credentials = ApiCredentials(endpoint: URL(string: "https://api.example.test")!, token: "TOKEN")
    let executor = ActionExecutor(intents: intents, http: http, credentials: credentials)
    _ = respond(executor, "pk.0", userInfo([call()]), log: log)
    let request = http.requests[0]
    XCTAssertEqual(request.httpMethod, "POST")
    XCTAssertEqual(request.url?.absoluteString, "http://[::1]:8080/api/act?sig=abc")
    XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"), "the signature is the authority; no token")
    XCTAssertNil(request.value(forHTTPHeaderField: "Content-Type"), "an empty body with a JSON type is a 400")
    XCTAssertNil(request.httpBody)
  }

  // MARK: the system option

  func testAuthenticationRequiredBecomesTheCategoryOptionOnlyWhenAsked() {
    XCTAssertTrue(ActionCategoryBuilder.options(for: call(auth: true)).contains(.authenticationRequired))
    XCTAssertFalse(ActionCategoryBuilder.options(for: call(auth: false)).contains(.authenticationRequired))
    let built = ActionCategoryBuilder.build(categoryId: "C", actions: [call(auth: true), call()], hasToken: false)
    XCTAssertTrue(built.category!.actions[0].options.contains(.authenticationRequired))
    XCTAssertFalse(built.category!.actions[1].options.contains(.authenticationRequired))
    let navigate = ActionModel(type: .navigate, value: "https://viewer.example.test/c/1", title: "Open")
    XCTAssertTrue(ActionCategoryBuilder.options(for: navigate).contains(.foreground))
    XCTAssertFalse(ActionCategoryBuilder.options(for: call()).contains(.foreground))
  }

  func testTheContentExtensionBarIsBuiltFromTheNotificationNotTheCategory() {
    let actions = [
      call(auth: true),
      ActionModel(type: .navigate, value: "https://viewer.example.test/c/1", title: "Open", destructive: true),
    ]
    let records = ButtonRecord.decode(userInfo: userInfo(actions))
    let bar = ActionCategoryBuilder.notificationActions(for: records)
    XCTAssertEqual(bar.map(\.identifier), ["pk.0", "pk.1"])
    XCTAssertEqual(bar.map(\.title), ["Silence", "Open"])
    XCTAssertTrue(bar[0].options.contains(.authenticationRequired))
    XCTAssertTrue(bar[1].options.contains(.destructive))
  }

  // MARK: pending intent

  func testNavigateWritesTheIntentAndAsksForTheAppOnce() {
    let log = EventLog()
    let executor = ActionExecutor(intents: intents, http: FakeHTTP(log: log), credentials: nil)
    let navigate = ActionModel(type: .navigate, value: "https://viewer.example.test/camera/7?at=1", title: "Open")
    XCTAssertEqual(respond(executor, "pk.0", userInfo([navigate]), log: log), .openApp)
    XCTAssertEqual(log.events, ["completion"], "navigation makes no request")
    let intent = intents.consume()
    XCTAssertEqual(intent?.url, "https://viewer.example.test/camera/7?at=1")
    XCTAssertEqual(intent?.notificationId, "11111111-2222-3333-4444-555555555555")
    XCTAssertNil(intents.consume(), "an intent is consumed exactly once")
  }

  func testOpenNotificationAndTheDefaultTapUseTheTapURL() {
    let log = EventLog()
    let executor = ActionExecutor(intents: intents, http: FakeHTTP(log: log), credentials: nil)
    let info = userInfo([ActionModel(type: .openNotification, value: "n-1", title: "Open")], tap: "dominevo://camera/9")
    XCTAssertEqual(respond(executor, "pk.0", info, log: log), .openApp)
    XCTAssertEqual(intents.consume()?.url, "dominevo://camera/9")
    XCTAssertEqual(respond(executor, UNNotificationDefaultActionIdentifier, info, log: log), .openApp)
    XCTAssertEqual(intents.consume()?.url, "dominevo://camera/9")
  }

  func testTheIntentCarriesTheRequestIdentifierOfItsNotification() {
    let log = EventLog()
    let executor = ActionExecutor(intents: intents, http: FakeHTTP(log: log), credentials: nil)
    let info = userInfo([ActionModel(type: .navigate, value: "dominevo://camera/3", title: "Open")])
    let done = expectation(description: "respond")
    executor.respond(actionIdentifier: "pk.0", userInfo: info, requestIdentifier: "req-A") { _ in done.fulfill() }
    wait(for: [done], timeout: 2)
    XCTAssertEqual(intents.consume()?.requestIdentifier, "req-A")
  }

  func testTheAppDoesNotOverwriteWhatTheExtensionAlreadyHandled() {
    let log = EventLog()
    let executor = ActionExecutor(intents: intents, http: FakeHTTP(log: log), credentials: nil)
    let mine = userInfo([ActionModel(type: .navigate, value: "dominevo://camera/1", title: "Open")])
    let newer = userInfo([ActionModel(type: .navigate, value: "dominevo://camera/2", title: "Open")])
    // The extension runs the pinned notification's action, then forwards the response to the app.
    let done = expectation(description: "extension")
    executor.respond(actionIdentifier: "pk.0", userInfo: mine, requestIdentifier: "req-A") { _ in done.fulfill() }
    wait(for: [done], timeout: 2)
    // The app's copy of the same response carries another payload.
    let again = expectation(description: "app")
    executor.respond(actionIdentifier: "pk.0", userInfo: newer, requestIdentifier: "req-A") { outcome in
      XCTAssertEqual(outcome, .openApp)
      again.fulfill()
    }
    wait(for: [again], timeout: 2)
    XCTAssertEqual(intents.consume()?.url, "dominevo://camera/1", "the extension's decision stands")
  }

  func testADifferentActionOrRequestIsStillWritten() {
    let log = EventLog()
    let executor = ActionExecutor(intents: intents, http: FakeHTTP(log: log), credentials: nil)
    let first = userInfo([ActionModel(type: .navigate, value: "dominevo://camera/1", title: "Open")])
    let second = userInfo([ActionModel(type: .navigate, value: "dominevo://camera/2", title: "Open")])
    for (info, rid) in [(first, "req-A"), (second, "req-B")] {
      let done = expectation(description: rid)
      executor.respond(actionIdentifier: "pk.0", userInfo: info, requestIdentifier: rid) { _ in done.fulfill() }
      wait(for: [done], timeout: 2)
    }
    XCTAssertEqual(intents.consume()?.url, "dominevo://camera/2")
  }

  func testAStaleIntentIsDroppedNotActedOn() {
    let past = Date(timeIntervalSinceNow: -(PendingIntentStore.timeToLive + 5))
    intents.write(PendingIntent(url: "dominevo://camera/1", notificationId: nil, at: past))
    XCTAssertNil(intents.consume())
    XCTAssertNil(intents.consume())
  }

  // MARK: gating

  func testTokenGatedActionsNeverRunWithoutATokenAndAUnknownButtonIsIgnored() {
    let log = EventLog()
    let http = FakeHTTP(log: log)
    let executor = ActionExecutor(intents: intents, http: http, credentials: nil)
    let mark = ActionModel(type: .markAsRead, value: nil, title: "Read")
    let info = userInfo([mark])
    // The category builder already drops it without a token: no record to tap.
    XCTAssertEqual(respond(executor, "pk.0", info, log: log), .ignored("unknown-button"))
    let direct = ActionModel(type: .markAsRead, value: "mark_as_read_notification", title: "Read")
    let outcome = runSync { await executor.execute(direct, notificationId: "n", tapURL: nil) }
    XCTAssertEqual(outcome, .ignored("token-required"))
    XCTAssertTrue(http.requests.isEmpty)
  }

  func testAnApiActionCarriesTheBearerToken() {
    let log = EventLog()
    let http = FakeHTTP(log: log)
    let credentials = ApiCredentials(endpoint: URL(string: "https://api.example.test/")!, token: "TOKEN")
    let executor = ActionExecutor(intents: intents, http: http, credentials: credentials)
    let mark = ActionModel(type: .markAsRead, value: "mark_as_read_notification", title: "Read")
    let outcome = runSync { await executor.execute(mark, notificationId: "n-1", tapURL: nil) }
    XCTAssertEqual(outcome, .completed)
    XCTAssertEqual(http.requests[0].url?.absoluteString, "https://api.example.test/api/v1/notifications/n-1/read")
    XCTAssertEqual(http.requests[0].httpMethod, "PATCH")
    XCTAssertEqual(http.requests[0].value(forHTTPHeaderField: "Authorization"), "Bearer TOKEN")
    let snooze = ActionModel(type: .snooze, value: "5", title: "Snooze")
    XCTAssertEqual(runSync { await executor.execute(snooze, notificationId: "n-1", tapURL: nil) }, .ignored("unsupported"))
    XCTAssertEqual(http.requests.count, 1)
  }

  private func runSync(_ work: @escaping () async -> ActionOutcome) -> ActionOutcome? {
    let done = expectation(description: "work")
    var result: ActionOutcome?
    Task {
      result = await work()
      done.fulfill()
    }
    wait(for: [done], timeout: 5)
    return result
  }
}
