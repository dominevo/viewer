import XCTest

@testable import PushKitCore

private func wrap(_ json: String) -> Data { Data(#"{"result":{"data":{"json":\#(json)}}}"#.utf8) }

private final class StubGrantTransport: LiveGrant.Transport {
  private(set) var posts = 0
  var pending: ((LiveGrant.Response) -> Void)?
  var answer: LiveGrant.Response?

  func post(_ url: URL, timeout: TimeInterval, completion: @escaping (LiveGrant.Response) -> Void) {
    posts += 1
    if let answer { completion(answer) } else { pending = completion }
  }
}

private let passBody = """
  {"embedUrl":"https://hub.example.com/embed/live?cam=7","shareToken":"TOKEN-1","expiresAt":"2026-12-12T10:10:00Z",\
  "hubBase":"https://hub.example.com","deviceId":7}
  """

private let t0 = ISO8601DateFormatter().date(from: "2026-12-12T10:00:00Z")!

final class CameraControlsTests: XCTestCase {
  // MARK: decoding

  func testListDecodesActionsAndDevicesAndIgnoresUnknownKinds() throws {
    let body = wrap(
      """
      {"entries":[
        {"kind":"action","actionId":"a1","name":"Gate","needsInput":false},
        {"kind":"scene","sceneId":"s1","name":"Future"},
        {"kind":"device","deviceId":4,"name":"Door","family":"lock","state":{"known":true,"value":"locked"},\
      "control":{"kind":"lock","actionId":"lock.unlock","label":"Unlock"},"confirm":true},
        {"kind":"device","deviceId":5,"name":"Lamp","family":"switch","state":{"known":false},"control":null,"confirm":false},
        {"kind":"device","name":"Broken"},
        {"kind":"device","deviceId":"not-a-number","name":"Typed wrong","family":"switch"}
      ]}
      """)
    let entries = try XCTUnwrap(CameraControls.parseList(body))
    XCTAssertEqual(entries.count, 3, "the unknown kind and the malformed entry are dropped")
    XCTAssertEqual(entries[0], .action(.init(actionID: "a1", name: "Gate", needsInput: false)))
    guard case .device(let door) = entries[1], case .device(let lamp) = entries[2] else { return XCTFail("devices") }
    XCTAssertEqual(door.state, "locked")
    XCTAssertEqual(door.control?.actionID, "lock.unlock")
    XCTAssertTrue(door.confirm)
    XCTAssertNil(lamp.state, "an unknown state is nil, never off")
    XCTAssertNil(lamp.control)
  }

  func testListRejectsAnotherShape() {
    XCTAssertNil(CameraControls.parseList(Data("nope".utf8)))
    XCTAssertNil(CameraControls.parseList(Data(#"{"error":{"json":{"message":"x"}}}"#.utf8)))
  }

  func testRunDecodesOkAndRefusals() {
    XCTAssertEqual(CameraControls.parseRun(wrap(#"{"status":"ok"}"#)), .ok)
    XCTAssertEqual(CameraControls.parseRun(wrap(#"{"status":"refused","reason":"no-access"}"#)), .refused(.noAccess))
    XCTAssertEqual(CameraControls.parseRun(wrap(#"{"status":"refused","reason":"not-linked"}"#)), .refused(.notLinked))
    XCTAssertEqual(CameraControls.parseRun(wrap(#"{"status":"refused","reason":"brand-new"}"#)), .refused(.unavailable))
    XCTAssertNil(CameraControls.parseRun(wrap(#"{"status":"maybe"}"#)))
  }

  func testRequestsCarryTheBearerAndTheSuperjsonEnvelope() throws {
    let outcome = LiveGrant.outcome(for: .init(status: 200, body: Data(passBody.utf8)), now: t0)
    let pass = try XCTUnwrap(outcome.pass)
    let list = try XCTUnwrap(CameraControls.listRequest(pass))
    XCTAssertEqual(list.httpMethod, "GET")
    XCTAssertEqual(list.value(forHTTPHeaderField: "Authorization"), "Bearer TOKEN-1")
    let comps = URLComponents(url: list.url!, resolvingAgainstBaseURL: false)!
    XCTAssertEqual(comps.path, "/trpc/cameraControls.list")
    XCTAssertEqual(comps.queryItems?.first?.value, #"{"json":{"deviceId":7}}"#)
    let run = try XCTUnwrap(CameraControls.runRequest(pass, target: .device(id: 4, control: "lock.unlock")))
    XCTAssertEqual(run.httpMethod, "POST")
    XCTAssertEqual(run.url?.path, "/trpc/cameraControls.run")
    let sent = try JSONSerialization.jsonObject(with: run.httpBody!) as! [String: Any]
    let input = sent["json"] as! [String: Any]
    XCTAssertEqual(input["deviceId"] as? Int, 7)
    XCTAssertEqual((input["target"] as! [String: Any])["control"] as? String, "lock.unlock")
  }

  func testStatusMapping() {
    XCTAssertEqual(CameraControls.failure(for: .init(status: 401, body: Data())), .unauthorized)
    XCTAssertEqual(CameraControls.failure(for: .init(status: 403, body: Data())), .unauthorized)
    XCTAssertEqual(CameraControls.failure(for: .init(status: 500, body: Data())), .unavailable)
    XCTAssertEqual(CameraControls.failure(for: .init(status: nil, body: Data())), .unavailable)
    XCTAssertNil(CameraControls.failure(for: .init(status: 200, body: Data())))
  }

  // MARK: chips

  func testChipsOmitInputActionsAndGreyAControlLessDevice() {
    let entries: [CameraControls.Entry] = [
      .action(.init(actionID: "a1", name: "Gate", needsInput: false)),
      .action(.init(actionID: "a2", name: "Ask", needsInput: true)),
      .device(.init(deviceID: 5, name: "Lamp", family: "switch", state: nil, control: nil, confirm: false)),
      .device(
        .init(
          deviceID: 4, name: "Door", family: "lock", state: "locked",
          control: .init(kind: "lock", actionID: "lock.unlock", label: "Unlock"), confirm: true)),
    ]
    let chips = ControlChips.chips(from: entries, preferredLanguages: ["it"])
    XCTAssertEqual(chips.map(\.title), ["Gate", "Lamp", "Door"])
    XCTAssertFalse(chips[1].isEnabled, "no control: state only")
    XCTAssertEqual(chips[2].state, "Bloccata")
    XCTAssertEqual(chips[2].verb, "Sblocca")
    XCTAssertTrue(chips[2].needsConfirm)
  }

  // MARK: confirm

  func testConfirmTwoTapsWithinWindowRun() {
    var arm = ConfirmArm()
    XCTAssertEqual(arm.tap(key: "door", needsConfirm: true, now: t0), .armed)
    XCTAssertTrue(arm.isArmed(key: "door", now: t0.addingTimeInterval(2.9)))
    XCTAssertEqual(arm.tap(key: "door", needsConfirm: true, now: t0.addingTimeInterval(2.9)), .run)
    XCTAssertFalse(arm.isArmed(key: "door", now: t0.addingTimeInterval(3)), "running disarms")
  }

  func testConfirmAfterWindowReArmsAndAnotherChipTakesOver() {
    var arm = ConfirmArm()
    XCTAssertEqual(arm.tap(key: "door", needsConfirm: true, now: t0), .armed)
    XCTAssertFalse(arm.isArmed(key: "door", now: t0.addingTimeInterval(3.1)))
    XCTAssertEqual(arm.tap(key: "door", needsConfirm: true, now: t0.addingTimeInterval(3.1)), .armed)
    // the timer restarted at the re-arm
    XCTAssertEqual(arm.tap(key: "door", needsConfirm: true, now: t0.addingTimeInterval(6)), .run)
    XCTAssertEqual(arm.tap(key: "a", needsConfirm: true, now: t0), .armed)
    XCTAssertEqual(arm.tap(key: "b", needsConfirm: true, now: t0.addingTimeInterval(1)), .armed)
    XCTAssertEqual(arm.tap(key: "a", needsConfirm: true, now: t0.addingTimeInterval(2)), .armed, "b took over")
  }

  func testNoConfirmRunsOnTheFirstTap() {
    var arm = ConfirmArm()
    XCTAssertEqual(arm.tap(key: "lamp", needsConfirm: false, now: t0), .run)
  }

  // MARK: the pass

  private func broker(
    _ transport: StubGrantTransport, store: InMemorySecretStore? = nil, now: Date = t0
  ) -> LivePassBroker {
    let cache = store.map { LivePassCache(store: $0, servicePrefix: "pk-test") }
    return LivePassBroker(cache: cache, transport: transport, now: { now })
  }

  private let grant = URL(string: "https://hub.example.com/addon/x/nc-action/g1?exp=1&sig=S")!

  func testOneExchangePerNotificationAcrossExpandAndLiveTap() {
    let transport = StubGrantTransport()
    transport.answer = .init(status: 200, body: Data(passBody.utf8))
    let broker = broker(transport)
    var seen: [LiveGrant.Outcome] = []
    broker.pass(id: "n1", grant: grant) { seen.append($0) }  // expand
    broker.pass(id: "n1", grant: grant) { seen.append($0) }  // LIVE tap, no cache
    XCTAssertEqual(transport.posts, 1)
    XCTAssertNotNil(seen[0].pass)
    XCTAssertEqual(seen[1].failure, .expired, "a grant already used and no pass kept is expired, never a second POST")
  }

  func testLiveTapDuringTheExchangeWaitsForTheSameAnswer() {
    let transport = StubGrantTransport()
    let broker = broker(transport)
    var seen: [LiveGrant.Outcome] = []
    broker.pass(id: "n1", grant: grant) { seen.append($0) }
    broker.pass(id: "n1", grant: grant) { seen.append($0) }
    XCTAssertEqual(transport.posts, 1)
    XCTAssertTrue(seen.isEmpty)
    transport.pending?(.init(status: 200, body: Data(passBody.utf8)))
    XCTAssertEqual(seen.count, 2)
    XCTAssertEqual(seen.compactMap(\.pass).count, 2)
  }

  func testCachedPassServesLaterAskersAndAnotherNotificationExchangesAgain() {
    let transport = StubGrantTransport()
    transport.answer = .init(status: 200, body: Data(passBody.utf8))
    let store = InMemorySecretStore()
    let broker = broker(transport, store: store)
    broker.pass(id: "n1", grant: grant) { _ in }
    var again: LiveGrant.Outcome?
    broker.pass(id: "n1", grant: grant) { again = $0 }
    XCTAssertEqual(transport.posts, 1)
    XCTAssertEqual(again?.pass?.shareToken, "TOKEN-1")
    XCTAssertNotNil(again?.liveURL)
    broker.pass(id: "n2", grant: grant) { _ in }
    XCTAssertEqual(transport.posts, 2)
  }

  // MARK: the cache

  func testCacheRoundTripExpiryAndPruning() throws {
    let store = InMemorySecretStore()
    let cache = LivePassCache(store: store, servicePrefix: "pk-test")
    let pass = try XCTUnwrap(LiveGrant.outcome(for: .init(status: 200, body: Data(passBody.utf8)), now: t0).pass)
    cache.write(pass, id: "n1", now: t0)
    XCTAssertEqual(cache.read(id: "n1", now: t0.addingTimeInterval(60)), pass)
    XCTAssertNil(cache.read(id: "other", now: t0))
    // 10 minutes minus the margin: gone, and removed from the store
    XCTAssertNil(cache.read(id: "n1", now: t0.addingTimeInterval(598)))
    XCTAssertNil(store.items["pk-test.livePass.n1"])
    // an expired pass is pruned when the next one is written
    cache.write(pass, id: "old", now: t0)
    cache.write(pass, id: "new", now: t0.addingTimeInterval(700))
    XCTAssertNil(store.items["pk-test.livePass.old"])
    XCTAssertNotNil(store.items["pk-test.livePass.new"])
  }

  func testTheTokenLivesOnlyInTheSecretStore() throws {
    let store = InMemorySecretStore()
    let pass = try XCTUnwrap(LiveGrant.outcome(for: .init(status: 200, body: Data(passBody.utf8)), now: t0).pass)
    LivePassCache(store: store, servicePrefix: "pk-test").write(pass, id: "n1", now: t0)
    let keys = store.items.keys
    XCTAssertTrue(keys.allSatisfy { $0.hasPrefix("pk-test.livePass") })
    XCTAssertFalse(keys.contains { $0.contains("TOKEN-1") }, "the token is the value, never part of a name")
  }

  func testExchangeBodyWithoutAHubOriginGivesLiveButNoPass() {
    let body = #"{"embedUrl":"https://hub.example.com/e","shareToken":"T"}"#
    let outcome = LiveGrant.outcome(for: .init(status: 200, body: Data(body.utf8)), now: t0)
    XCTAssertNotNil(outcome.liveURL)
    XCTAssertNil(outcome.pass)
    let clear = #"{"embedUrl":"https://hub.example.com/e","shareToken":"T","hubBase":"http://hub.example.com","deviceId":1}"#
    XCTAssertNil(LiveGrant.outcome(for: .init(status: 200, body: Data(clear.utf8)), now: t0).pass, "https only")
  }

  // MARK: redaction

  func testTheShareTokenNeverReachesALogLine() {
    let line = PushKitLog.format("controls", ["shareToken": "TOKEN-9", "count": 2])
    XCTAssertFalse(line.contains("TOKEN-9"))
    XCTAssertTrue(line.contains("count=2"))
    XCTAssertFalse(LogRedaction.redact(text: "list failed shareToken=TOKEN-9").contains("TOKEN-9"))
    XCTAssertFalse(LogRedaction.redact(text: "sent Bearer TOKEN-9").contains("TOKEN-9"))
    let outcome = LiveGrant.outcome(for: .init(status: 200, body: Data(passBody.utf8)), now: t0)
    XCTAssertFalse(outcome.logLine.contains("TOKEN-1"))
  }
}
