import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchHubWireTests: XCTestCase {
  private let hub = URL(string: "https://hub.example.com/base/")!
  private let credential = WatchCredential(token: "tok", expiresAt: 5_000, refreshAfter: 3_000)

  func testRefreshIsDueFromRefreshAfterAndWhenExpired() {
    XCTAssertFalse(credential.refreshDue(nowMs: 2_999))
    XCTAssertTrue(credential.refreshDue(nowMs: 3_000))
    XCTAssertFalse(WatchHubWire.refreshNeeded(credential, nowMs: 2_000))
    XCTAssertTrue(WatchHubWire.refreshNeeded(credential, nowMs: 3_001))
    // A clock that jumped past expiry also asks, whatever refreshAfter says.
    let odd = WatchCredential(token: "t", expiresAt: 1_000, refreshAfter: 9_000)
    XCTAssertTrue(WatchHubWire.refreshNeeded(odd, nowMs: 1_500))
  }

  func testReportRespectsTheMinimumGap() {
    XCTAssertTrue(WatchHubWire.reportAllowed(lastAttemptMs: nil, nowMs: 1))
    XCTAssertFalse(WatchHubWire.reportAllowed(lastAttemptMs: 1_000, nowMs: 10_999))
    XCTAssertTrue(WatchHubWire.reportAllowed(lastAttemptMs: 1_000, nowMs: 11_000))
  }

  func testPairAnswerDecodesAndRefusesAPartialBody() throws {
    let body = """
      {"deviceId":9,"credential":{"token":"t","expiresAt":2000,"refreshAfter":1000},"hubId":"h","hubName":"Home",
       "mediaBase":{"public":"https://m.example.com","local":null}}
      """
    let answer = try XCTUnwrap(WatchHubWire.decodePair(Data(body.utf8)))
    XCTAssertEqual(answer.deviceId, 9)
    XCTAssertEqual(answer.credential, WatchCredential(token: "t", expiresAt: 2000, refreshAfter: 1000))
    XCTAssertEqual(answer.mediaBase, WatchMediaBase(public: "https://m.example.com", local: nil))
    XCTAssertNil(WatchHubWire.decodePair(Data(#"{"deviceId":9,"hubId":"h","hubName":"x"}"#.utf8)))
    XCTAssertNil(WatchHubWire.decodePair(Data(#"{"deviceId":0,"credential":{"token":"t","expiresAt":1,"refreshAfter":1},"hubId":"h","hubName":"x","mediaBase":{}}"#.utf8)))
  }

  func testCredentialAnswerUnchangedAndRotated() {
    XCTAssertEqual(
      WatchHubWire.decodeCredential(Data(#"{"rotated":false,"expiresAt":77}"#.utf8)), .unchanged(expiresAt: 77))
    let rotated = #"{"rotated":true,"expiresAt":9,"credential":{"token":"n","expiresAt":9,"refreshAfter":5}}"#
    XCTAssertEqual(
      WatchHubWire.decodeCredential(Data(rotated.utf8)), .rotated(WatchCredential(token: "n", expiresAt: 9, refreshAfter: 5)))
    // rotated:true without a credential is not a rotation the watch can use.
    XCTAssertNil(WatchHubWire.decodeCredential(Data(#"{"rotated":true,"expiresAt":9}"#.utf8)))
  }

  func testReportAnswers() {
    XCTAssertEqual(WatchHubWire.decodeReport(Data(#"{"accepted":true}"#.utf8)), .accepted)
    XCTAssertEqual(WatchHubWire.decodeReport(Data(#"{"accepted":false,"reason":"too-soon"}"#.utf8)), .tooSoon)
    XCTAssertEqual(WatchHubWire.decodeReport(Data(#"{"accepted":false,"reason":"x"}"#.utf8)), .refused("x"))
    XCTAssertNil(WatchHubWire.decodeReport(Data("nope".utf8)))
  }

  func testA401IsUnpairedExceptAStaleToken() {
    XCTAssertEqual(WatchHubWire.bearerVerdict(status: 200, refusalReason: nil), .ok)
    XCTAssertEqual(WatchHubWire.bearerVerdict(status: 401, refusalReason: "revoked"), .unpaired)
    XCTAssertEqual(WatchHubWire.bearerVerdict(status: 401, refusalReason: "invalid"), .unpaired)
    XCTAssertEqual(WatchHubWire.bearerVerdict(status: 401, refusalReason: nil), .unpaired)
    // Only a rotated token can be a superseded one; an expired token cannot refresh itself, so it is a re-pair.
    XCTAssertEqual(WatchHubWire.bearerVerdict(status: 401, refusalReason: "expired"), .unpaired)
    XCTAssertEqual(WatchHubWire.bearerVerdict(status: 401, refusalReason: "rotated"), .staleToken)
    XCTAssertEqual(WatchHubWire.bearerVerdict(status: 403, refusalReason: "scope"), .other)
    XCTAssertEqual(WatchHubWire.bearerVerdict(status: 503, refusalReason: nil), .other)
  }

  func testPairOutcomeNamesOnly() {
    XCTAssertEqual(WatchHubWire.pairOutcome(status: 201, decoded: true), "paired")
    XCTAssertEqual(WatchHubWire.pairOutcome(status: 201, decoded: false), "failed")
    XCTAssertEqual(WatchHubWire.pairOutcome(status: 401, decoded: false), "invalid")
    XCTAssertEqual(WatchHubWire.pairOutcome(status: 415, decoded: false), "badRequest")
    XCTAssertEqual(WatchHubWire.pairOutcome(status: 500, decoded: false), "failed")
    XCTAssertEqual(WatchHubWire.pairOutcome(status: nil, decoded: false), "unreachable")
  }

  func testRequestsCarryTheCredentialInTheHeaderOnly() throws {
    let pair = try XCTUnwrap(
      WatchHubWire.pairRequest(
        hub: hub, grant: "dwp_x", installationId: "inst",
        facts: .init(name: "W", model: "Watch", osName: "watchOS", osVersion: "11", appVersion: "1"), replaceDeviceId: nil))
    XCTAssertEqual(pair.url?.path, "/base/addon/provider-personal-devices/watch/pair")
    XCTAssertNil(pair.value(forHTTPHeaderField: "Authorization"))
    let body = try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(pair.httpBody)) as? [String: Any])
    XCTAssertEqual(body["grant"] as? String, "dwp_x")
    XCTAssertNil(body["replaceDeviceId"])

    let refresh = try XCTUnwrap(WatchHubWire.credentialRequest(hub: hub, token: "tok"))
    XCTAssertEqual(refresh.value(forHTTPHeaderField: "Authorization"), "Bearer tok")
    XCTAssertNil(refresh.httpBody)

    let frame = try XCTUnwrap(WatchHubWire.liveFrameRequest(hub: hub, token: "tok", cameraId: 12, sid: "s1", after: 4))
    XCTAssertEqual(frame.url?.path, "/base/addon/stream-broker/live/12/frame")
    XCTAssertEqual(frame.url?.query, "sid=s1&after=4")
    XCTAssertEqual(frame.value(forHTTPHeaderField: "Authorization"), "Bearer tok")
    XCTAssertFalse(frame.url?.absoluteString.contains("tok") ?? true)
    let first = try XCTUnwrap(WatchHubWire.liveFrameRequest(hub: hub, token: "tok", cameraId: 12, sid: "s1", after: nil))
    XCTAssertEqual(first.url?.query, "sid=s1")
  }

  func testReportBodyBoundsTheBatteryAndNamesTheState() throws {
    let request = try XCTUnwrap(
      WatchHubWire.reportRequest(
        hub: hub, token: "tok",
        report: .init(installationId: "i", atMs: 1_700_000_000_000, batteryPercent: 140, charging: true, foreground: true)))
    let body = try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(request.httpBody)) as? [String: Any])
    XCTAssertEqual((body["battery"] as? [String: Any])?["level"] as? Double, 100)
    XCTAssertEqual(body["appState"] as? String, "foreground")
    let bare = try XCTUnwrap(
      WatchHubWire.reportRequest(
        hub: hub, token: "tok", report: .init(installationId: "i", atMs: 1, batteryPercent: nil, charging: nil, foreground: nil)))
    let bareBody = try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(bare.httpBody)) as? [String: Any])
    XCTAssertNil(bareBody["battery"])
    XCTAssertNil(bareBody["appState"])
  }

  func testGrantFromThePhoneNeedsAGrantAndAUsableHub() {
    let ok: [String: Any] = ["kind": "watch-pair", "pairingId": "p1", "grant": "dwp_abc", "hubs": ["https://h.example.com", "ftp://x"]]
    XCTAssertEqual(WatchPairingGrant(ok)?.hubs, ["https://h.example.com"])
    XCTAssertEqual(WatchPairingGrant(ok)?.name, "Apple Watch")
    XCTAssertNil(WatchPairingGrant(["kind": "watch-pair", "pairingId": "p1", "grant": "nope", "hubs": ["https://h.example.com"]]))
    XCTAssertNil(WatchPairingGrant(["kind": "watch-pair", "pairingId": "p1", "grant": "dwp_abc", "hubs": ["ftp://x"]]))
    XCTAssertNil(WatchPairingGrant(["kind": "probe", "pairingId": "p1", "grant": "dwp_abc", "hubs": ["https://h.example.com"]]))
  }

  func testLiveBasesAreDistinctAndOrdered() {
    let record = WatchPairingRecord(
      deviceId: 1, hubId: "h", hubName: "n", hubBase: "https://a", mediaBase: WatchMediaBase(public: "https://a", local: "http://b"),
      credential: credential)
    XCTAssertEqual(record.liveBases, ["https://a", "http://b"])
  }

  func testThePairingReportNamesTheHubsAndNeverTheCredential() {
    let record = WatchPairingRecord(
      deviceId: 1, hubId: "h", hubName: "n", hubBase: "https://a", mediaBase: WatchMediaBase(public: "https://a", local: nil),
      credential: credential)
    let paired = WatchPairingReport.body(WatchPairingBook(records: [record]))
    XCTAssertEqual(paired["kind"] as? String, "watch-pair-state")
    XCTAssertEqual(paired["paired"] as? Bool, true)
    XCTAssertEqual(paired["hubBase"] as? String, "https://a")
    XCTAssertEqual(paired["hubBases"] as? [String], ["https://a"])
    XCTAssertEqual(Set(paired.keys), ["kind", "paired", "hubBase", "hubBases", "unkeyedHubBases", WatchMuteFact.reportKey, WatchMuteFact.buttonsKey])
    XCTAssertEqual(paired[WatchMuteFact.reportKey] as? Bool, true, "this app draws the mute durations by itself")
    XCTAssertEqual(paired[WatchMuteFact.buttonsKey] as? Bool, true, "and sets the system's list by itself")
    let unpaired = WatchPairingReport.body(WatchPairingBook())
    XCTAssertEqual(unpaired["paired"] as? Bool, false)
    XCTAssertNil(unpaired["hubBase"])
  }

  func testListenAudioDecodesAndIsAbsentWithoutIt() {
    let base = #""sid":"s","w":320,"fps":2,"keepaliveMs":15000,"pollMs":8000"#
    let path = "/addon/stream-broker/live-audio/7/SECRETTOKEN/index.m3u8"
    let with = WatchHubWire.decodeLiveSession(Data(#"{\#(base),"audio":{"url":"\#(path)"}}"#.utf8))
    XCTAssertEqual(with?.audioURL, path)
    XCTAssertNil(WatchHubWire.decodeLiveSession(Data("{\(base)}".utf8))?.audioURL)
    XCTAssertNil(WatchHubWire.decodeLiveSession(Data(#"{\#(base),"audio":{"url":""}}"#.utf8))?.audioURL)
    XCTAssertNil(WatchHubWire.decodeLiveSession(Data(#"{\#(base),"audio":{}}"#.utf8))?.audioURL)
  }

  func testAudioURLResolvesHttpsOnly() throws {
    let hub = try XCTUnwrap(URL(string: "https://hub.example:8443/prefix"))
    let path = "/addon/stream-broker/live-audio/7/TOK/index.m3u8"
    XCTAssertEqual(WatchHubWire.audioURL(path, hub: hub)?.absoluteString, "https://hub.example:8443/prefix" + path)
    let slashed = try XCTUnwrap(URL(string: "https://hub.example/base/"))
    XCTAssertEqual(WatchHubWire.audioURL(path, hub: slashed)?.absoluteString, "https://hub.example/base" + path)
    let bare = try XCTUnwrap(URL(string: "https://hub.example"))
    XCTAssertEqual(WatchHubWire.audioURL(path, hub: bare)?.absoluteString, "https://hub.example" + path)
    XCTAssertEqual(WatchHubWire.audioURL("https://other.example" + path, hub: hub)?.host, "other.example")
    XCTAssertNil(WatchHubWire.audioURL("http://other.example" + path, hub: hub))
    XCTAssertNil(WatchHubWire.audioURL("//evil.example" + path, hub: hub))
  }

  func testAudioURLRedactionHidesTheCredential() throws {
    let url = try XCTUnwrap(URL(string: "https://hub.example/addon/stream-broker/live-audio/7/SECRETTOKEN/index.m3u8?x=SECRETTOKEN"))
    let shown = WatchHubWire.redactedAudio(url)
    XCTAssertFalse(shown.contains("SECRETTOKEN"))
    XCTAssertEqual(shown, "https://hub.example/addon/stream-broker/live-audio/7/<redacted>/index.m3u8")
    let other = try XCTUnwrap(URL(string: "https://hub.example/odd/SECRETTOKEN"))
    XCTAssertFalse(WatchHubWire.redactedAudio(other).contains("SECRETTOKEN"))
  }

  func testKeepaliveIsAPatchWithTheSid() throws {
    let hub = try XCTUnwrap(URL(string: "https://hub.example"))
    let request = try XCTUnwrap(WatchHubWire.liveKeepaliveRequest(hub: hub, token: "t", cameraId: 5, sid: "abc"))
    XCTAssertEqual(request.httpMethod, "PATCH")
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example/addon/stream-broker/live/5/session?sid=abc")
  }

  func testLiveSessionAndRefusalDecode() {
    let session = #"{"sid":"s","w":320,"fps":2,"slot":"low","ladder":{},"keepaliveMs":15000,"pollMs":8000}"#
    XCTAssertEqual(WatchHubWire.decodeLiveSession(Data(session.utf8))?.pollMs, 8000)
    XCTAssertNil(WatchHubWire.decodeLiveSession(Data(#"{"sid":"s"}"#.utf8)))
    XCTAssertEqual(
      WatchHubWire.decodeLiveRefusal(Data(#"{"reason":"expired","retryAfterS":3}"#.utf8), header: nil),
      WatchLiveRefusal(reason: "expired", retryAfterS: 3))
    XCTAssertEqual(WatchHubWire.decodeLiveRefusal(Data(), header: "revoked")?.reason, "revoked")
  }

  // MARK: Refresh decisions

  func testATransientRefreshFailureIsNotAnUnpair() {
    // No answer at all, a 5xx, a gateway page and a 200 that does not decode all keep the record.
    for (status, decoded) in [(nil, false), (500, false), (502, false), (503, false), (200, false), (404, false)] as [(Int?, Bool)] {
      XCTAssertEqual(
        WatchHubWire.refreshStep(status: status, decoded: decoded, sentToken: "a", heldToken: "a"), .transient,
        "status \(String(describing: status))")
    }
  }

  func testOnlyA401OfTheHeldTokenUnpairs() {
    XCTAssertEqual(WatchHubWire.refreshStep(status: 401, decoded: false, sentToken: "a", heldToken: "a"), .unpair)
    XCTAssertEqual(WatchHubWire.refreshStep(status: 200, decoded: true, sentToken: "a", heldToken: "a"), .apply)
    // The record is gone (unpaired meanwhile): nothing to refresh.
    XCTAssertEqual(WatchHubWire.refreshStep(status: 200, decoded: true, sentToken: "a", heldToken: nil), .unpair)
  }

  func testARotatedAnswerAfterAConcurrentRefreshNeitherUnpairsNorOverwrites() {
    // Two callers sent token "a"; the first stored "b". The second's 401 (token already rotated) or its own 200
    // arrives while the keychain holds "b": drop it, keep "b".
    XCTAssertEqual(WatchHubWire.refreshStep(status: 401, decoded: false, sentToken: "a", heldToken: "b"), .superseded)
    XCTAssertEqual(WatchHubWire.refreshStep(status: 200, decoded: true, sentToken: "a", heldToken: "b"), .superseded)
    XCTAssertEqual(WatchHubWire.refreshStep(status: nil, decoded: false, sentToken: "a", heldToken: "b"), .superseded)
  }

  func testAStaleTokenRefusalRetriesWithTheNewerHeldTokenWithoutRefreshing() {
    XCTAssertTrue(WatchHubWire.retryWithoutRefresh(sentToken: "a", heldToken: "b"))
    XCTAssertFalse(WatchHubWire.retryWithoutRefresh(sentToken: "b", heldToken: "b"))
    XCTAssertFalse(WatchHubWire.retryWithoutRefresh(sentToken: "a", heldToken: nil))
    // And the 401 vocabulary that leads there: stale is refreshed, anything else is unpaired.
    XCTAssertEqual(WatchHubWire.bearerVerdict(status: 401, refusalReason: "rotated"), .staleToken)
    for reason in ["revoked", "scope", "invalid", "expired", nil] {
      XCTAssertEqual(WatchHubWire.bearerVerdict(status: 401, refusalReason: reason), .unpaired, "\(reason ?? "nil")")
    }
    // The header wins over a body reason.
    XCTAssertEqual(
      WatchHubWire.decodeLiveRefusal(Data(#"{"reason":"expired"}"#.utf8), header: "rotated")?.reason, "rotated")
  }
}
