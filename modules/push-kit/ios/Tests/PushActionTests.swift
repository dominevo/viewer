import UserNotifications
import XCTest

@testable import PushKitCore

/// Body-aware fake: answers with a canned status and body.
final class BodyHTTP: HTTPSending {
  var status = 200
  var body = Data()
  var failure: Error?
  private(set) var requests: [URLRequest] = []
  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    requests.append(request)
    if let failure = failure { throw failure }
    return HTTPResponse(status: status, body: body)
  }
}

final class PushActionTests: XCTestCase {
  private let n = "dlv_AbCdEfGhIjKlMnOpQrStUv"

  private func parse(_ plaintext: [String: Any], language: String = "en") throws -> PushPayload {
    let blob = try JSONSerialization.data(withJSONObject: plaintext)
    return try PushPayload.parse(userInfo: ["e": "sealed", "n": n], language: language) { _ in blob }
  }

  // MARK: payload fields and typed actions

  func testHubKeyAndMoreAreRead() throws {
    let p = try parse(["h": "https://hub.example.test", "k": "AbC-_9", "more": "https://hub.example.test/m/1"])
    XCTAssertEqual(p.hub, "https://hub.example.test")
    XCTAssertEqual(p.capability, "AbC-_9")
    XCTAssertEqual(p.more, "https://hub.example.test/m/1")
    let bare = try parse([:])
    XCTAssertNil(bare.hub)
    XCTAssertNil(bare.capability)
    XCTAssertNil(bare.more)
  }

  func testTypedActionsKeepOrderAndGetLocalTitles() throws {
    let acts: [[String: Any]] = [
      ["t": "SNOOZE", "v": 30], ["t": "POSTPONE", "v": 120], ["t": "DELETE"], ["t": "MARK_AS_READ"],
      ["t": "OPEN_NOTIFICATION"], ["t": "NOPE"],
    ]
    let en = try parse(["act": acts])
    XCTAssertEqual(en.actions.map(\.type), [.snooze, .postpone, .delete, .markAsRead, .openNotification])
    XCTAssertEqual(
      en.actions.map(\.title), ["Mute 30 min", "Postpone 2 h", "Delete", "Mark as read", "Open"])
    XCTAssertEqual(en.actions.map(\.minutes), [30, 120, nil, nil, nil])
    XCTAssertEqual(en.droppedActionCount, 1)
    XCTAssertTrue(en.actions[2].destructive)
    let it = try parse(["act": acts], language: "it")
    XCTAssertEqual(
      it.actions.map(\.title), ["Silenzia 30 min", "Rimanda 2 h", "Elimina", "Segna come letto", "Apri"])
  }

  func testRuleButtonsKeepTheirShape() throws {
    let p = try parse(["act": [["t": 5, "v": "POST::https://hub.example.test/x?sig=1", "title": "Silence"]]])
    XCTAssertEqual(p.actions.map(\.type), [.backgroundCall])
    XCTAssertEqual(p.actions[0].title, "Silence")
  }

  // MARK: builder

  func testNoFourButtonCap() {
    let many = (0..<7).map { ActionModel(type: .navigate, value: "https://x.example.test/\($0)", title: "B\($0)") }
    let built = ActionCategoryBuilder.build(categoryId: "C", actions: many, hasToken: false)
    XCTAssertEqual(built.buttons.count, 7)
    XCTAssertTrue(built.dropped.isEmpty)
  }

  func testTypedActionNeedsHubAccessNotAToken() throws {
    let p = try parse(["act": [["t": "SNOOZE", "v": 30], ["t": "OPEN_NOTIFICATION"]]])
    let without = ActionCategoryBuilder.build(categoryId: "C", actions: p.actions, hasToken: true)
    XCTAssertEqual(without.buttons.map(\.action.type), [.openNotification])
    XCTAssertEqual(without.dropped, [DroppedAction(type: .snooze, reason: "hub-access-required")])
    let with = ActionCategoryBuilder.build(categoryId: "C", actions: p.actions, hasToken: false, hasHubAccess: true)
    XCTAssertEqual(with.buttons.map(\.action.type), [.snooze, .openNotification])
  }

  // MARK: executor

  private func tapInfo(_ act: [String: Any], h: String? = "https://hub.example.test", k: String? = "KEY") throws
    -> [AnyHashable: Any]
  {
    let p = try parse(["act": [act]])
    let built = ActionCategoryBuilder.build(categoryId: "C", actions: p.actions, hasToken: false, hasHubAccess: true)
    var info: [AnyHashable: Any] = ["n": n, PushKitUserInfo.buttons: ActionCategoryBuilder.userInfoValue(for: built.buttons)]
    if let h = h { info[PushKitUserInfo.hub] = h }
    if let k = k { info[PushKitUserInfo.capability] = k }
    return info
  }

  private func executor(_ http: HTTPSending, removed: @escaping ([String]) -> Void = { _ in }) -> ActionExecutor {
    let store = PendingIntentStore(defaults: UserDefaults(suiteName: "pa-\(UUID().uuidString)")!, servicePrefix: "pa")
    return ActionExecutor(intents: store, http: http, credentials: nil, removeDelivered: removed)
  }

  func testSnoozePostsTheCapabilityWithoutAuthorization() async throws {
    let http = BodyHTTP()
    http.body = Data(#"{"ok":true}"#.utf8)
    let outcome = await executor(http).outcome(
      actionIdentifier: "pk.0", userInfo: try tapInfo(["t": "SNOOZE", "v": 30]))
    XCTAssertEqual(outcome, .completed)
    let request = try XCTUnwrap(http.requests.first)
    XCTAssertEqual(request.httpMethod, "POST")
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example.test" + PushActionRoute.path)
    XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "application/json")
    XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
    let body = try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(request.httpBody)) as? [String: Any])
    XCTAssertEqual(body["n"] as? String, n)
    XCTAssertEqual(body["k"] as? String, "KEY")
    XCTAssertEqual(body["t"] as? String, "SNOOZE")
    XCTAssertEqual(body["v"] as? Int, 30)
  }

  func testATypedActionNamesTheDeliveryByItsReferenceOnly() async throws {
    // The hub looks `n` up in its delivery index and answers an old name 404, so the phone never sends one.
    for old in ["7", "rule-1:trk-1:tgt-1", "11111111-2222-3333-4444-555555555555"] {
      let http = BodyHTTP()
      var info = try tapInfo(["t": "SNOOZE", "v": 30])
      info["n"] = old
      _ = await executor(http).outcome(actionIdentifier: "pk.0", userInfo: info)
      XCTAssertTrue(http.requests.isEmpty, old)
    }
  }

  func testMarkAsReadCarriesNoMinutes() async throws {
    let http = BodyHTTP()
    http.body = Data(#"{"ok":true}"#.utf8)
    _ = await executor(http).outcome(actionIdentifier: "pk.0", userInfo: try tapInfo(["t": "MARK_AS_READ"]))
    let body = try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(http.requests[0].httpBody)) as? [String: Any])
    XCTAssertNil(body["v"])
    XCTAssertEqual(body["t"] as? String, "MARK_AS_READ")
  }

  func testRejectedAndUnauthorizedAreFailuresNotCompletions() async throws {
    let rejected = BodyHTTP()
    rejected.body = Data(#"{"ok":false,"reason":"expired"}"#.utf8)
    let r = await executor(rejected).outcome(actionIdentifier: "pk.0", userInfo: try tapInfo(["t": "SNOOZE", "v": 5]))
    XCTAssertEqual(r, .failed("rejected-expired"))
    let denied = BodyHTTP()
    denied.status = 401
    let d = await executor(denied).outcome(actionIdentifier: "pk.0", userInfo: try tapInfo(["t": "SNOOZE", "v": 5]))
    XCTAssertEqual(d, .failed("http-401"))
  }

  func testTypedActionWithoutHubOrKeyDoesNotCall() async throws {
    let http = BodyHTTP()
    let o = await executor(http).outcome(
      actionIdentifier: "pk.0", userInfo: try tapInfo(["t": "SNOOZE", "v": 5], h: nil, k: nil))
    XCTAssertEqual(o, .ignored("hub-access-required"))
    XCTAssertTrue(http.requests.isEmpty)
    let insecure = await executor(http).outcome(
      actionIdentifier: "pk.0", userInfo: try tapInfo(["t": "SNOOZE", "v": 5], h: "http://hub.example.test"))
    XCTAssertEqual(insecure, .ignored("hub-access-required"))
    XCTAssertTrue(http.requests.isEmpty)
  }

  func testDeleteRemovesTheDeliveredNotificationWhateverTheResult() async throws {
    for status in [200, 500] {
      let http = BodyHTTP()
      http.status = status
      http.body = Data(#"{"ok":true}"#.utf8)
      var removed: [String] = []
      _ = await executor(http, removed: { removed += $0 }).outcome(
        actionIdentifier: "pk.0", userInfo: try tapInfo(["t": "DELETE"]), requestIdentifier: "REQ")
      XCTAssertEqual(removed, ["REQ"], "status \(status)")
    }
    let failing = BodyHTTP()
    failing.failure = URLError(.notConnectedToInternet)
    var removed: [String] = []
    _ = await executor(failing, removed: { removed += $0 }).outcome(
      actionIdentifier: "pk.0", userInfo: try tapInfo(["t": "DELETE"]), requestIdentifier: "REQ")
    XCTAssertEqual(removed, ["REQ"])
    let snooze = BodyHTTP()
    var none: [String] = []
    _ = await executor(snooze, removed: { none += $0 }).outcome(
      actionIdentifier: "pk.0", userInfo: try tapInfo(["t": "SNOOZE", "v": 5]), requestIdentifier: "REQ")
    XCTAssertTrue(none.isEmpty)
  }

  func testTypedOpenNotificationOpensTheApp() async throws {
    let http = BodyHTTP()
    let o = await executor(http).outcome(
      actionIdentifier: "pk.0", userInfo: try tapInfo(["t": "OPEN_NOTIFICATION"]), requestIdentifier: "REQ")
    XCTAssertEqual(o, .openApp)
    XCTAssertTrue(http.requests.isEmpty)
    let option = ActionCategoryBuilder.options(
      for: ActionModel(type: .openNotification, value: n, title: "Open"))
    XCTAssertTrue(option.contains(.foreground))
  }

  // MARK: more

  private lazy var moreURL = "push/delivery/\(n)"
  private let creds = ApiCredentials(endpoint: URL(string: "https://hub.example.test")!, token: "DEVICE-TOKEN")

  private func trimmed() throws -> (PushPayload, [AnyHashable: Any]) {
    let info: [AnyHashable: Any] = ["e": "trimmed", "n": n]
    let blob = try JSONSerialization.data(withJSONObject: ["tit": "short", "more": moreURL])
    return (try PushPayload.parse(userInfo: info) { _ in blob }, info)
  }

  private func full(_ sealed: String) throws -> Data {
    guard sealed == "full-sealed" else { throw PushPayloadError.decryptionFailed }
    return try JSONSerialization.data(
      withJSONObject: ["tit": "Full title", "bdy": "long body", "h": "https://hub.example.test"])
  }

  func testMoreIsFetchedAndReplacesTheTrimmedPayload() async throws {
    let (payload, info) = try trimmed()
    let http = BodyHTTP()
    http.body = Data(#"{"e":"full-sealed"}"#.utf8)
    let result = await PushMore.resolve(payload, userInfo: info, http: http, credentials: creds, open: { try self.full($0) })
    XCTAssertEqual(result.title, "Full title")
    XCTAssertEqual(result.body, "long body")
    XCTAssertEqual(result.notificationId, payload.notificationId)
    let request = try XCTUnwrap(http.requests.first)
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example.test/addon/provider-personal-devices/push/delivery/dlv_AbCdEfGhIjKlMnOpQrStUv")
    XCTAssertEqual(request.timeoutInterval, 4)
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
    XCTAssertFalse(request.url?.absoluteString.contains("DEVICE-TOKEN") ?? true)
  }

  func testTheLookComesFromTheFullPayloadWhenThePushDroppedIt() async throws {
    let bid = "5a7b0c1e-0000-4000-8000-000000000001"
    let info: [AnyHashable: Any] = ["e": "trimmed", "n": n]
    let blob = try JSONSerialization.data(withJSONObject: ["tit": "short", "bid": bid, "more": moreURL])
    let payload = try PushPayload.parse(userInfo: info) { _ in blob }
    XCTAssertNil(payload.bucketIdentity())
    let http = BodyHTTP()
    http.body = Data(#"{"e":"full-sealed"}"#.utf8)
    let result = await PushMore.resolve(payload, userInfo: info, http: http, credentials: creds, open: { _ in
      try JSONSerialization.data(withJSONObject: ["tit": "T", "bid": bid, "bn": "Family", "bi": "glyph:home", "bc": "#10b981"])
    })
    let identity = try XCTUnwrap(result.bucketIdentity())
    XCTAssertEqual(identity, BucketIdentity(id: bid, name: "Family", glyph: .home, colorHex: "#10B981"))
  }

  func testNoNameAndNoMoreIsThePlainNotification() throws {
    let bid = "5a7b0c1e-0000-4000-8000-000000000001"
    let blob = try JSONSerialization.data(withJSONObject: ["tit": "short", "bid": bid])
    let payload = try PushPayload.parse(userInfo: ["e": "trimmed", "n": n]) { _ in blob }
    XCTAssertNil(payload.more)
    XCTAssertNil(payload.bucketIdentity())
    XCTAssertNil(payload.communicationSender(bucket: payload.bucketIdentity()))
  }

  func testMoreFailuresKeepTheTrimmedPayload() async throws {
    let (payload, info) = try trimmed()
    let notFound = BodyHTTP(); notFound.status = 404
    let timeout = BodyHTTP(); timeout.failure = URLError(.timedOut)
    let badJSON = BodyHTTP(); badJSON.body = Data("nope".utf8)
    let wrongSlot = BodyHTTP(); wrongSlot.body = Data(#"{"e":"other-slot-sealed"}"#.utf8)
    for http in [notFound, timeout, badJSON, wrongSlot] {
      let result = await PushMore.resolve(payload, userInfo: info, http: http, credentials: creds, open: { try self.full($0) })
      XCTAssertEqual(result, payload)
    }
  }

  private func payloadWithMore(_ more: String) throws -> (PushPayload, [AnyHashable: Any]) {
    let blob = try JSONSerialization.data(withJSONObject: ["more": more])
    let info: [AnyHashable: Any] = ["e": "t", "n": n]
    return (try PushPayload.parse(userInfo: info) { _ in blob }, info)
  }

  func testMoreIsNeverFetchedForAnythingButARelativeHubPath() async throws {
    for more in ["http://hub.example.test/m", "https://hub.example.test/m?sig=S", "/push/delivery/x", "push/../x", "push/delivery/\(n)?a=1",
      "push/delivery/rule-1:trk-1:tgt-1", "push/delivery/11111111-2222-3333-4444-555555555555", "push/delivery/d1"] {
      let (payload, info) = try payloadWithMore(more)
      let http = BodyHTTP()
      let result = await PushMore.resolve(payload, userInfo: info, http: http, credentials: creds, open: { try self.full($0) })
      XCTAssertEqual(result, payload)
      XCTAssertTrue(http.requests.isEmpty, more)
    }
  }

  func testAMalformedReferenceInMoreIsLoggedAsABadPath() async throws {
    let (payload, info) = try payloadWithMore("push/delivery/dlv_short")
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("more-\(UUID().uuidString)")
    defer { try? FileManager.default.removeItem(at: dir) }
    let store = PushKitLogStore(directory: dir, maxEntries: 50, flushInterval: 60)
    let http = BodyHTTP()
    let result = await PushMore.resolve(
      payload, userInfo: info, http: http, credentials: creds, open: { try self.full($0) },
      log: PushKitLog(subsystem: "test", source: "nse", store: store))
    XCTAssertEqual(result, payload)
    XCTAssertTrue(http.requests.isEmpty)
    store.flush()
    XCTAssertEqual(store.readLogs(source: "nse").first?.metadata?["reason"], "bad-path")
  }

  func testMoreIsNeverFetchedOverAClearEndpointOrWithoutCredentials() async throws {
    let (payload, info) = try payloadWithMore("push/delivery/\(n)")
    let http = BodyHTTP()
    let clear = ApiCredentials(endpoint: URL(string: "http://hub.example.test")!, token: "T")
    let r1 = await PushMore.resolve(payload, userInfo: info, http: http, credentials: clear, open: { try self.full($0) })
    let r2 = await PushMore.resolve(payload, userInfo: info, http: http, credentials: nil, open: { try self.full($0) })
    XCTAssertEqual(r1, payload)
    XCTAssertEqual(r2, payload)
    XCTAssertTrue(http.requests.isEmpty)
  }

  func testMoreRefusalsAreLoggedByReasonWithoutTheTokenOrThePath() async throws {
    let (payload, info) = try payloadWithMore("push/delivery/dlv_SECRETSECRETSECRETSECR")
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("more-\(UUID().uuidString)")
    defer { try? FileManager.default.removeItem(at: dir) }
    let store = PushKitLogStore(directory: dir, maxEntries: 50, flushInterval: 60)
    let http = BodyHTTP()
    http.status = 401
    http.body = Data(#"{"reason":"revoked"}"#.utf8)
    let result = await PushMore.resolve(
      payload, userInfo: info, http: http, credentials: creds, open: { try self.full($0) },
      log: PushKitLog(subsystem: "test", source: "nse", store: store))
    XCTAssertEqual(result, payload)
    XCTAssertEqual(http.requests.count, 1, "a 4xx is never retried")
    store.flush()
    let lines = store.readLogs(source: "nse")
    XCTAssertEqual(lines.first?.metadata?["reason"], "credential-revoked")
    let raw = String(describing: lines)
    XCTAssertFalse(raw.contains("DEVICE-TOKEN"))
    XCTAssertFalse(raw.contains("SECRETSECRETSECRETSECR"))
  }

  // MARK: review follow-ups

  func testRoutePathIsTheHubsFinalRoute() {
    XCTAssertEqual(PushActionRoute.path, "/addon/provider-personal-devices/action")
  }

  func testRateLimitIsTreatedLikeANetworkFailure() async throws {
    let http = BodyHTTP()
    http.status = 429
    let o = await executor(http).outcome(actionIdentifier: "pk.0", userInfo: try tapInfo(["t": "SNOOZE", "v": 5]))
    XCTAssertEqual(o, .failed("network"))
    http.status = 400
    let bad = await executor(http).outcome(actionIdentifier: "pk.0", userInfo: try tapInfo(["t": "SNOOZE", "v": 5]))
    XCTAssertEqual(bad, .failed("http-400"))
  }

  func testNetworkErrorCategoriesNeverCarryTheErrorText() {
    XCTAssertEqual(PushActionAccess.category(of: URLError(.timedOut)), "timeout")
    XCTAssertEqual(PushActionAccess.category(of: URLError(.notConnectedToInternet)), "offline")
    XCTAssertEqual(PushActionAccess.category(of: URLError(.serverCertificateUntrusted)), "tls")
    XCTAssertEqual(PushActionAccess.category(of: URLError(.badURL)), "other")
    XCTAssertEqual(PushActionAccess.category(of: PushPayloadError.decryptionFailed), "other")
  }

  func testMoreSupersedesEverythingIncludingTheTrimmedActions() async throws {
    let blob = try JSONSerialization.data(
      withJSONObject: ["tit": "short", "more": moreURL, "act": [["t": "DELETE"]]])
    let info: [AnyHashable: Any] = ["e": "t", "n": n, "f": "FP", "act": [["t": "MARK_AS_READ"]]]
    let payload = try PushPayload.parse(userInfo: info) { _ in blob }
    XCTAssertEqual(payload.actions.map(\.type), [.delete, .markAsRead])
    let http = BodyHTTP()
    http.body = Data(#"{"e":"full-sealed"}"#.utf8)
    let seen = EventLog()
    let result = await PushMore.resolve(payload, userInfo: info, http: http, credentials: creds, open: { sealed in
      seen.add(sealed)
      return try JSONSerialization.data(withJSONObject: ["tit": "Full", "act": [["t": "SNOOZE", "v": 10]]])
    })
    XCTAssertEqual(result.title, "Full")
    XCTAssertEqual(result.actions.map(\.type), [.snooze])
    XCTAssertEqual(result.notificationId, n)
  }

  func testTrimmedHubAndKeySurviveAFullPayloadWithoutThem() async throws {
    let blob = try JSONSerialization.data(
      withJSONObject: ["more": moreURL, "h": "https://hub.example.test", "k": "KEY"])
    let info: [AnyHashable: Any] = ["e": "t", "n": n]
    let payload = try PushPayload.parse(userInfo: info) { _ in blob }
    let http = BodyHTTP()
    http.body = Data(#"{"e":"x"}"#.utf8)
    let without = await PushMore.resolve(payload, userInfo: info, http: http, credentials: creds, open: { _ in
      try JSONSerialization.data(withJSONObject: ["tit": "Full"])
    })
    XCTAssertEqual(without.title, "Full")
    XCTAssertEqual(without.hub, "https://hub.example.test")
    XCTAssertEqual(without.capability, "KEY")
    let own = await PushMore.resolve(payload, userInfo: info, http: http, credentials: creds, open: { _ in
      try JSONSerialization.data(withJSONObject: ["h": "https://other.example.test", "k": "K2"])
    })
    XCTAssertEqual(own.hub, "https://other.example.test")
    XCTAssertEqual(own.capability, "K2")
  }

  func testOversizedOrEmptyMoreBodiesFallBack() async throws {
    let (payload, info) = try trimmed()
    let big = BodyHTTP()
    big.body = Data(#"{"e":"full-sealed","pad":""#.utf8) + Data(repeating: 0x61, count: 256 * 1024) + Data(#""}"#.utf8)
    let r1 = await PushMore.resolve(payload, userInfo: info, http: big, credentials: creds, open: { try self.full($0) })
    XCTAssertEqual(r1, payload)
    let empty = BodyHTTP()
    empty.body = Data(#"{"e":""}"#.utf8)
    let r2 = await PushMore.resolve(payload, userInfo: info, http: empty, credentials: creds, open: { _ in try self.full("full-sealed") })
    XCTAssertEqual(r2, payload)
  }

  func testHttpHubDropsTypedActions() throws {
    XCTAssertNil(PushActionAccess(hub: "http://hub.example.test", key: "K"))
    let p = try parse(["h": "http://hub.example.test", "k": "K", "act": [["t": "SNOOZE", "v": 5]]])
    let built = ActionCategoryBuilder.build(
      categoryId: "C", actions: p.actions, hasToken: false,
      hasHubAccess: PushActionAccess(hub: p.hub, key: p.capability) != nil)
    XCTAssertEqual(built.dropped, [DroppedAction(type: .snooze, reason: "hub-access-required")])
  }

  func testNavigateRuleButtonIsUnchanged() throws {
    let p = try parse(["act": [["t": 4, "v": "https://viewer.example.test/c/1", "title": "Open camera"]]])
    XCTAssertEqual(p.actions.count, 1)
    XCTAssertFalse(p.actions[0].typed)
    XCTAssertEqual(p.actions[0].resolve(hasToken: false), .navigate(destination: "https://viewer.example.test/c/1"))
    let named = try parse(["act": [["t": "NAVIGATE", "v": "https://viewer.example.test/c/1", "title": "x"]]])
    XCTAssertEqual(named.droppedActionCount, 1, "NAVIGATE is not a typed action name")
  }
}
