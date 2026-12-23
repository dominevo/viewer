import XCTest

@testable import PushKitCore

private func wrap(_ json: String) -> Data { Data(#"{"result":{"data":{"json":\#(json)}}}"#.utf8) }

private final class StubGrantTransport: LiveGrant.Transport {
  private(set) var posts = 0
  var pending: ((LiveGrant.Response) -> Void)?
  var answer: LiveGrant.Response?

  private(set) var requests: [URLRequest] = []

  func get(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
    requests.append(request)
    posts += 1
    if let answer { completion(answer) } else { pending = completion }
  }
}

private let passBody = """
  {"embedUrl":"https://hub.example.com/embed/live?cam=7","token":"TOKEN-1","expiresAt":1797070200000,\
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
        {"kind":"device","deviceId":4,"name":"Door","family":"lock","ik":"door-closed","state":{"known":true,"value":"locked"},\
      "control":{"kind":"lock","actionId":"lock.unlock","label":"Unlock"},"confirm":true,"guarded":true},
        {"kind":"device","deviceId":5,"name":"Lamp","family":"switch","state":{"known":false},"control":null,"confirm":false,"guarded":false},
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
    XCTAssertEqual(door.iconKey, "door-closed", "the hub's resolved icon key rides on the entry")
    XCTAssertNil(lamp.iconKey, "a hub that sends none leaves it nil")
    XCTAssertNil(lamp.state, "an unknown state is nil, never off")
    XCTAssertNil(lamp.control)
    XCTAssertTrue(door.guarded)
    XCTAssertFalse(lamp.guarded, "the hub's own verdict is taken as sent")
  }

  /// A hub that sends no `guarded`, and a cached list written before the field existed, read as guarded: never less careful.
  func testAGuardFlagTheHubDidNotSendReadsAsGuarded() throws {
    let body = wrap(
      """
      {"entries":[{"kind":"device","deviceId":5,"name":"Lamp","family":"switch","state":{"known":false},"control":null,"confirm":false}]}
      """)
    guard case .device(let lamp) = try XCTUnwrap(CameraControls.parseList(body)).first else { return XCTFail("device") }
    XCTAssertTrue(lamp.guarded)
    let old = Data(
      #"{"deviceID":5,"name":"Lamp","family":"switch","confirm":false}"#.utf8)
    XCTAssertTrue(try JSONDecoder().decode(CameraControls.DeviceEntry.self, from: old).guarded)
    XCTAssertTrue(ControlChips.chips(from: [.device(lamp)]).first?.isGuarded ?? false)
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

  private let credentials = ApiCredentials(
    endpoint: URL(string: "https://hub.example.com/prefix/")!, token: "DEVICE-TOKEN", expiresAt: nil)

  func testARunCarriesTheDeviceBearerTheCameraAndTheRealLockState() throws {
    for unlocked in [true, false] {
      let run = try XCTUnwrap(
        CameraControls.runRequest(
          credentials: credentials, deviceID: 101, target: .device(id: 4, control: "lock.unlock"), unlocked: unlocked))
      XCTAssertEqual(run.httpMethod, "POST")
      XCTAssertEqual(run.url?.absoluteString, "https://hub.example.com/prefix/trpc/cameraControls.run")
      XCTAssertEqual(run.value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
      let sent = try JSONSerialization.jsonObject(with: run.httpBody!) as! [String: Any]
      let input = sent["json"] as! [String: Any]
      XCTAssertEqual(input["deviceId"] as? Int, 101)
      XCTAssertEqual(input["unlocked"] as? Bool, unlocked)
      let target = input["target"] as! [String: Any]
      XCTAssertEqual(target["kind"] as? String, "device")
      XCTAssertEqual(target["deviceId"] as? Int, 4)
      XCTAssertEqual(target["control"] as? String, "lock.unlock")
      XCTAssertFalse(String(decoding: run.httpBody!, as: UTF8.self).contains("shareToken"))
    }
    let action = try XCTUnwrap(
      CameraControls.runRequest(credentials: credentials, deviceID: 101, target: .action(id: "a1"), unlocked: true))
    let target = ((try JSONSerialization.jsonObject(with: action.httpBody!) as! [String: Any])["json"] as! [String: Any])["target"]
    XCTAssertEqual(target as? [String: String], ["kind": "action", "actionId": "a1"])
  }

  func testARunNeverGoesToAClearTextHub() {
    let insecure = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T", expiresAt: nil)
    XCTAssertNil(CameraControls.runRequest(credentials: insecure, deviceID: 1, target: .action(id: "a"), unlocked: true))
  }

  func testPhoneLockedIsARefusalWithTheUnlockText() {
    XCTAssertEqual(CameraControls.parseRun(wrap(#"{"status":"refused","reason":"phone-locked"}"#)), .refused(.phoneLocked))
    XCTAssertEqual(ControlChips.text(for: .phoneLocked, preferredLanguages: ["en"]), ControlChips.text(.unlockToUse, preferredLanguages: ["en"]))
    XCTAssertEqual(ControlChips.text(for: .phoneLocked, preferredLanguages: ["it"]), "Sblocca per usare")
  }

  private final class Recorder: CameraControls.Transport {
    var requests: [URLRequest] = []
    var answers: [LiveGrant.Response]
    init(_ answers: [LiveGrant.Response]) { self.answers = answers }
    func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
      requests.append(request)
      completion(answers.removeFirst())
    }
  }

  func testTheListAfterARunIsAGetOnTheControlsReferenceAndNoControlsPostIsEverBuilt() throws {
    let list = LiveGrant.Response(
      status: 200, body: Data(#"{"deviceId":101,"listedAt":1,"items":[]}"#.utf8))
    let transport = Recorder([LiveGrant.Response(status: 200, body: wrap(#"{"status":"ok"}"#)), list])
    CameraControls.run(
      credentials: credentials, deviceID: 101, target: .action(id: "a1"), unlocked: true, transport: transport
    ) { _ in }
    ControlsPreview.list(path: "controls/dlv_AbCdEfGhIjKlMnOpQrStUv", credentials: credentials, transport: transport) { _ in }
    XCTAssertEqual(transport.requests.map(\.httpMethod), ["POST", "GET"])
    XCTAssertTrue(transport.requests[1].url!.path.hasSuffix("/controls/dlv_AbCdEfGhIjKlMnOpQrStUv"))
    XCTAssertFalse(transport.requests.contains { $0.httpMethod == "POST" && $0.url!.path.contains("/controls/") })
  }

  func testACredentialRefusalOnAListOrARunIsReportedOnceWithNoRetry() throws {
    var refusals = 0
    let transport = Recorder([
      LiveGrant.Response(status: 401, body: Data(#"{"reason":"revoked"}"#.utf8)),
      LiveGrant.Response(status: 403, body: Data()),
    ])
    var listed: Result<CameraControls.Preview, CameraControls.Failure>?
    ControlsPreview.list(
      path: "controls/dlv_AbCdEfGhIjKlMnOpQrStUv", credentials: credentials, transport: transport,
      onCredentialRefused: { _, _ in refusals += 1 }
    ) { listed = $0 }
    XCTAssertEqual(listed, .failure(.unauthorized))
    var ran: Result<CameraControls.RunResult, CameraControls.Failure>?
    CameraControls.run(
      credentials: credentials, deviceID: 101, target: .action(id: "a"), unlocked: true, transport: transport
    ) { ran = $0 }
    XCTAssertEqual(ran, .failure(.unauthorized))
    XCTAssertEqual(refusals, 1, "the revoked 401 acts on the slot; a bare 403 does not")
    XCTAssertEqual(transport.requests.count, 2)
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
      .device(.init(deviceID: 5, name: "Lamp", family: "switch", iconKey: nil, state: nil, control: nil, confirm: false)),
      .device(
        .init(
          deviceID: 4, name: "Door", family: "lock", iconKey: "door-closed", state: "locked",
          control: .init(kind: "lock", actionID: "lock.unlock", label: "Unlock"), confirm: true)),
    ]
    let chips = ControlChips.chips(from: entries, preferredLanguages: ["it"])
    XCTAssertEqual(chips.map(\.title), ["Gate", "Lamp", "Door"])
    XCTAssertFalse(chips[1].isEnabled, "no control: state only")
    XCTAssertEqual(chips[2].state, "Bloccata")
    XCTAssertEqual(chips[2].verb, "Sblocca")
    XCTAssertTrue(chips[2].needsConfirm)
    XCTAssertEqual(chips[2].iconKey, "door-closed")
    XCTAssertEqual(chips[2].deviceID, 4)
    XCTAssertEqual(chips[0].iconKey, ControlIcon.actionKey, "an action has no device icon: the fixed action glyph")
    XCTAssertNil(chips[0].deviceID)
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

  private let creds = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "DEVICE-TOKEN")
  private let path = "live/dlv_AbCdEfGhIjKlMnOpQrStUv"

  private func broker(
    _ transport: StubGrantTransport, store: InMemorySecretStore? = nil, now: Date = t0
  ) -> LivePassBroker {
    let cache = store.map { LivePassCache(store: $0, servicePrefix: "pk-test") }
    return LivePassBroker(cache: cache, transport: transport, now: { now })
  }

  func testTheGrantIsAGetWithTheBearerHeaderAndNoCredentialInTheURL() throws {
    let transport = StubGrantTransport()
    transport.answer = .init(status: 200, body: Data(passBody.utf8))
    broker(transport).pass(id: "n1", path: path, credentials: creds) { _ in }
    let request = try XCTUnwrap(transport.requests.first)
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example.com/addon/pipeline-analytics/live/dlv_AbCdEfGhIjKlMnOpQrStUv")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
  }

  func testALanRegisteredEndpointStillGetsTheControlsOfThePublicOrigin() throws {
    // The app registered the address it reached the hub on; the hub answers with its public endpoint, and the
    // live page and hubBase are built from that one. Controls follow the answer's own origin, not the LAN one.
    let lan = ApiCredentials(endpoint: URL(string: "https://192.0.2.10:8443")!, token: "DEVICE-TOKEN")
    let transport = StubGrantTransport()
    transport.answer = .init(status: 200, body: Data(passBody.utf8))
    var seen: LiveGrant.Outcome?
    broker(transport).pass(id: "n1", path: path, credentials: lan) { seen = $0 }
    XCTAssertEqual(seen?.pass?.hubBase.absoluteString, "https://hub.example.com")
    XCTAssertEqual(transport.requests.first?.url?.host, "192.0.2.10")
  }

  func testAClearEndpointIsNamedNotSilentlyDropped() {
    let clear = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T")
    let transport = StubGrantTransport()
    var seen: LiveGrant.Outcome?
    broker(transport).pass(id: "n1", path: path, credentials: clear) { seen = $0 }
    XCTAssertEqual(transport.posts, 0)
    XCTAssertTrue(seen?.logLine.contains("insecure-endpoint") ?? false)
  }

  func testWithoutCredentialsOrWithABadPathNothingIsPosted() {
    let transport = StubGrantTransport()
    var seen: [LiveGrant.Outcome] = []
    broker(transport).pass(id: "n1", path: path, credentials: nil) { seen.append($0) }
    broker(transport).pass(id: "n2", path: "live/dlv_AbCdEfGhIjKlMnOpQrStUv?x=1", credentials: creds) { seen.append($0) }
    XCTAssertEqual(transport.posts, 0)
    XCTAssertEqual(seen.map(\.failure), [.unavailable, .unavailable])
  }

  func testAMalformedDeliveryReferenceIsNamedBadPath() {
    let transport = StubGrantTransport()
    var seen: [LiveGrant.Outcome] = []
    for bad in ["live/dlv_short", "live/7/dlv_AbCdEfGhIjKlMnOpQrStUv", "live/rule-1:trk-1:tgt-1"] {
      broker(transport).pass(id: "n1", path: bad, credentials: creds) { seen.append($0) }
    }
    XCTAssertEqual(transport.posts, 0)
    XCTAssertTrue(seen.allSatisfy { $0.logLine.hasSuffix("not requested: bad-path") }, "\(seen.map(\.logLine))")
  }

  func testLiveTapDuringTheExchangeWaitsForTheSameAnswer() {
    let transport = StubGrantTransport()
    let broker = broker(transport)
    var seen: [LiveGrant.Outcome] = []
    broker.pass(id: "n1", path: path, credentials: creds) { seen.append($0) }
    broker.pass(id: "n1", path: path, credentials: creds) { seen.append($0) }
    XCTAssertEqual(transport.posts, 1)
    XCTAssertTrue(seen.isEmpty)
    transport.pending?(.init(status: 200, body: Data(passBody.utf8)))
    XCTAssertEqual(seen.count, 2)
    XCTAssertEqual(seen.compactMap(\.pass).count, 2)
  }

  func testAValidCachedPassIsServedWithoutAskingAgain() {
    let transport = StubGrantTransport()
    transport.answer = .init(status: 200, body: Data(passBody.utf8))
    let broker = broker(transport, store: InMemorySecretStore())
    broker.pass(id: "n1", path: path, credentials: creds) { _ in }
    var again: LiveGrant.Outcome?
    broker.pass(id: "n1", path: path, credentials: creds) { again = $0 }
    XCTAssertEqual(transport.posts, 1)
    XCTAssertEqual(again?.pass?.shareToken, "TOKEN-1")
    XCTAssertNotNil(again?.liveURL)
    broker.pass(id: "n2", path: path, credentials: creds) { _ in }
    XCTAssertEqual(transport.posts, 2, "another notification asks for its own pass")
  }

  func testAFreshPassIsAskedOfTheHubPastAValidCachedOneAndReplacesIt() {
    let transport = StubGrantTransport()
    transport.answer = .init(status: 200, body: Data(passBody.utf8))
    let broker = broker(transport, store: InMemorySecretStore())
    broker.pass(id: "n1", path: path, credentials: creds) { _ in }
    transport.answer = .init(status: 200, body: Data(passBody.replacingOccurrences(of: "TOKEN-1", with: "TOKEN-2").utf8))
    var fresh: LiveGrant.Outcome?
    broker.pass(id: "n1", path: path, credentials: creds, fresh: true) { fresh = $0 }
    XCTAssertEqual(transport.posts, 2, "the cached pass is not an answer to a fresh ask")
    XCTAssertEqual(fresh?.pass?.shareToken, "TOKEN-2")
    XCTAssertEqual(fresh?.fromCache, false)
    var later: LiveGrant.Outcome?
    broker.pass(id: "n1", path: path, credentials: creds) { later = $0 }
    XCTAssertEqual(transport.posts, 2)
    XCTAssertEqual(later?.pass?.shareToken, "TOKEN-2", "the fresh pass is the cached one now")
  }

  func testARefusedPassLeavesTheCacheEvenWhenTheFreshExchangeFails() {
    let transport = StubGrantTransport()
    transport.answer = .init(status: 200, body: Data(passBody.utf8))
    let broker = broker(transport, store: InMemorySecretStore())
    broker.pass(id: "n1", path: path, credentials: creds) { _ in }
    // The hub refused that token; the exchange for a fresh one does not get through.
    broker.forget(id: "n1")
    transport.answer = .init(status: nil, body: Data())
    var fresh: LiveGrant.Outcome?
    broker.pass(id: "n1", path: path, credentials: creds, fresh: true) { fresh = $0 }
    XCTAssertNil(fresh?.liveURL)
    var later: LiveGrant.Outcome?
    broker.pass(id: "n1", path: path, credentials: creds) { later = $0 }
    XCTAssertEqual(transport.posts, 3, "the refused pass is not served: the hub is asked again")
    XCTAssertNil(later?.pass)
    XCTAssertEqual(later?.fromCache, false)
  }

  func testAnExpiredPassIsAskedForAgainByALaterProcess() {
    let store = InMemorySecretStore()
    let first = StubGrantTransport()
    first.answer = .init(status: 200, body: Data(passBody.utf8))
    broker(first, store: store).pass(id: "n1", path: path, credentials: creds) { _ in }
    // a new extension process, an hour later (the pass has expired), same keychain
    let second = StubGrantTransport()
    second.answer = .init(status: 200, body: Data(passBody.utf8))
    var seen: LiveGrant.Outcome?
    broker(second, store: store, now: t0.addingTimeInterval(3600)).pass(id: "n1", path: path, credentials: creds) { seen = $0 }
    XCTAssertEqual(second.posts, 1, "shown again after expiry: the grant is requested again")
    XCTAssertNotNil(seen?.pass)
  }

  func testAGoneAnswerIsFinalForTheProcessAndNeverRetried() {
    for status in [404, 410] {
      let transport = StubGrantTransport()
      transport.answer = .init(status: status, body: Data(#"{"reason":"expired"}"#.utf8))
      let b = broker(transport)
      var seen: [LiveGrant.Outcome] = []
      b.pass(id: "n1", path: path, credentials: creds) { seen.append($0) }
      b.pass(id: "n1", path: path, credentials: creds) { seen.append($0) }
      XCTAssertEqual(transport.posts, 1, "status \(status)")
      XCTAssertEqual(seen.map(\.failure), [.gone, .gone])
    }
  }

  func testACredentialRefusalIsLoggedByReasonAndNotRetriedInALoop() {
    let transport = StubGrantTransport()
    transport.answer = .init(status: 401, body: Data(#"{"reason":"rotated"}"#.utf8))
    var seen: LiveGrant.Outcome?
    broker(transport).pass(id: "n1", path: path, credentials: creds) { seen = $0 }
    XCTAssertEqual(transport.posts, 1)
    XCTAssertEqual(seen?.failure, .unavailable)
    XCTAssertTrue(seen?.logLine.contains("credential-rotated") ?? false)
    XCTAssertFalse(seen?.logLine.contains("DEVICE-TOKEN") ?? true)
  }

  // MARK: the cache

  func testCacheRoundTripExpiryAndPrunesAfterADay() throws {
    let store = InMemorySecretStore()
    let cache = LivePassCache(store: store, servicePrefix: "pk-test")
    let pass = try XCTUnwrap(LiveGrant.outcome(for: .init(status: 200, body: Data(passBody.utf8)), now: t0).pass)
    cache.write(pass, id: "n1", now: t0)
    XCTAssertEqual(cache.read(id: "n1", now: t0.addingTimeInterval(60)), pass)
    XCTAssertNil(cache.read(id: "other", now: t0))
    XCTAssertNil(cache.read(id: "n1", now: t0.addingTimeInterval(598)))
    XCTAssertTrue(cache.hasRecord(id: "n1"))
    // a record older than a day goes, with its pass, when the next pass is written
    cache.write(pass, id: "new", now: t0.addingTimeInterval(86_401))
    XCTAssertNil(store.items["pk-test.livePass.n1"])
    XCTAssertFalse(cache.hasRecord(id: "n1"))
    XCTAssertTrue(cache.hasRecord(id: "new"))
  }

  // MARK: the wire, as the hub sends it

  func testTheExactHubBodyDecodesWithAnEpochMillisecondNumber() throws {
    let hub = #"{"embedUrl":"https://hub.example.com/embed/live?cam=7","token":"TOKEN-1","expiresAt":1797070200000,"hubBase":"https://hub.example.com","deviceId":7}"#
    let outcome = LiveGrant.outcome(for: .init(status: 200, body: Data(hub.utf8)), now: t0)
    XCTAssertNotNil(outcome.liveURL, "LIVE must survive the real answer")
    XCTAssertNil(outcome.failure)
    let pass = try XCTUnwrap(outcome.pass)
    XCTAssertEqual(pass.expiresAt, Date(timeIntervalSince1970: 1_797_070_200))
    XCTAssertEqual(pass.deviceID, 7)
  }

  func testAnExpiryOfAnotherShapeIsAbsentNotAFailedBody() throws {
    let odd = #"{"embedUrl":"https://hub.example.com/e","token":"T","expiresAt":"soon","hubBase":"https://hub.example.com","deviceId":7}"#
    let outcome = LiveGrant.outcome(for: .init(status: 200, body: Data(odd.utf8)), now: t0)
    XCTAssertNotNil(outcome.liveURL)
    XCTAssertEqual(outcome.pass?.expiresAt, t0.addingTimeInterval(LiveGrant.defaultLifetime))
  }

  // MARK: where the bearer may go

  func testAHubBaseOnAnotherOriginNeverGetsATokenButLiveStillWorks() {
    for evil in ["https://evil.example.net", "https://hub.example.com.evil.net", "https://hub.example.com:8443", "http://hub.example.com"] {
      let body = #"{"embedUrl":"https://hub.example.com/e","token":"T","expiresAt":1797070200000,"hubBase":"\#(evil)","deviceId":7}"#
      let outcome = LiveGrant.outcome(for: .init(status: 200, body: Data(body.utf8)), now: t0)
      XCTAssertNil(outcome.pass, evil)
      XCTAssertNotNil(outcome.liveURL, evil)
      XCTAssertNotNil(outcome.warning, evil)
      XCTAssertFalse(outcome.warning?.contains("evil") ?? false, "the warning names no host")
    }
  }

  func testTheHubBaseKeepsItsPathPrefixAndLosesQueryAndFragment() throws {
    let body = #"{"embedUrl":"https://hub.example.com/e","token":"T","expiresAt":1797070200000,"hubBase":"https://hub.example.com/prefix?a=1#f","deviceId":7}"#
    let pass = try XCTUnwrap(LiveGrant.outcome(for: .init(status: 200, body: Data(body.utf8)), now: t0).pass)
    XCTAssertEqual(pass.hubBase.absoluteString, "https://hub.example.com/prefix")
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
    let body = #"{"embedUrl":"https://hub.example.com/e","token":"T"}"#
    let outcome = LiveGrant.outcome(for: .init(status: 200, body: Data(body.utf8)), now: t0)
    XCTAssertNotNil(outcome.liveURL)
    XCTAssertNil(outcome.pass)
    let clear = #"{"embedUrl":"https://hub.example.com/e","token":"T","hubBase":"http://hub.example.com","deviceId":1}"#
    XCTAssertNil(LiveGrant.outcome(for: .init(status: 200, body: Data(clear.utf8)), now: t0).pass, "https only")
  }

  // MARK: redaction

  func testTheShareTokenNeverReachesALogLine() {
    let line = PushKitLog.format("controls", ["token": "TOKEN-9", "count": 2])
    XCTAssertFalse(line.contains("TOKEN-9"))
    XCTAssertTrue(line.contains("count=2"))
    XCTAssertFalse(LogRedaction.redact(text: "list failed shareToken=TOKEN-9").contains("TOKEN-9"))
    XCTAssertFalse(LogRedaction.redact(text: "sent Bearer TOKEN-9").contains("TOKEN-9"))
    let outcome = LiveGrant.outcome(for: .init(status: 200, body: Data(passBody.utf8)), now: t0)
    XCTAssertFalse(outcome.logLine.contains("TOKEN-1"))
  }
}
