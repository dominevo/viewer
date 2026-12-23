import XCTest

@testable import PushKitCore

final class LiveHlsTests: XCTestCase {
  private let sessionPath = "/addon/stream-broker/live-hls/12/session"
  private let mediaToken = String(repeating: "a", count: 32)
  private let secret = "share-token-secret"

  private func target(base: String = "https://hub.example") -> LiveHls.Target {
    LiveHls.Target(
      offer: LiveHls.Offer(sessionPath: sessionPath, profile: "low"), hubBase: URL(string: base)!, token: secret,
      deviceID: 12)
  }

  private func pass(hls: LiveHls.Offer? = nil) -> LivePass {
    LivePass(
      shareToken: secret, embedURL: "https://hub.example/viewer/embed", expiresAt: Date(timeIntervalSince1970: 2_000),
      hubBase: URL(string: "https://hub.example")!, deviceID: 12, hls: hls)
  }

  private func response(_ status: Int?, _ json: String = "") -> LiveGrant.Response {
    LiveGrant.Response(status: status, body: Data(json.utf8))
  }

  private func sessionJSON(sid: String = "abc123", url: String? = nil, keepaliveMs: Int = 15_000) -> String {
    let media = url ?? "/addon/stream-broker/live-hls-media/12/\(mediaToken)/index.m3u8"
    return #"{"sid":"\#(sid)","url":"\#(media)","profile":"low","keepaliveMs":\#(keepaliveMs),"partTargetMs":250}"#
  }

  // MARK: the offer in the exchange answer

  func testAnAnswerWithoutHlsIsThePageAndNamesNoReason() {
    XCTAssertEqual(LiveHls.decision(liveTransport: nil, sessionPath: nil, profile: nil, deviceId: 12), .page(skipped: nil))
    XCTAssertEqual(
      LiveHls.decision(liveTransport: "webrtc", sessionPath: sessionPath, profile: "low", deviceId: 12),
      .page(skipped: nil))
  }

  func testAnHlsAnswerIsAnOfferOnlyForTheSessionPathOfItsOwnCamera() {
    XCTAssertEqual(
      LiveHls.decision(liveTransport: "hls", sessionPath: sessionPath, profile: "mid", deviceId: 12),
      .hls(LiveHls.Offer(sessionPath: sessionPath, profile: "mid")))
    for bad in [
      "/addon/stream-broker/live-hls/13/session", "https://evil.example/addon/stream-broker/live-hls/12/session",
      "/addon/stream-broker/live-hls/12/session?x=1", "/addon/other/live-hls/12/session", "",
    ] {
      XCTAssertEqual(
        LiveHls.decision(liveTransport: "hls", sessionPath: bad, profile: "low", deviceId: 12),
        .page(skipped: "bad-offer"), bad)
    }
    XCTAssertEqual(
      LiveHls.decision(liveTransport: "hls", sessionPath: nil, profile: "low", deviceId: 12), .page(skipped: "bad-offer"))
    XCTAssertEqual(
      LiveHls.decision(liveTransport: "hls", sessionPath: sessionPath, profile: "4k", deviceId: 12),
      .page(skipped: "bad-offer"))
    XCTAssertEqual(
      LiveHls.decision(liveTransport: "hls", sessionPath: sessionPath, profile: "low", deviceId: nil),
      .page(skipped: "bad-offer"))
  }

  // MARK: which transport the pane opens

  func testTheRouteIsHlsOnlyWithAnOfferAPassAndNoEarlierFallBack() {
    let offer = LiveHls.Offer(sessionPath: sessionPath, profile: "low")
    XCTAssertEqual(LiveHls.route(.hls(offer), pass: pass(), fellBack: false), .hls(target()))
    XCTAssertEqual(LiveHls.route(.hls(offer), pass: nil, fellBack: false), .page(skipped: "no-hub-base"))
    XCTAssertEqual(LiveHls.route(.hls(offer), pass: pass(), fellBack: true), .page(skipped: "fell-back"))
    XCTAssertEqual(LiveHls.route(.page(skipped: nil), pass: pass(), fellBack: false), .page(skipped: nil))
    XCTAssertEqual(LiveHls.route(.page(skipped: "bad-offer"), pass: pass(), fellBack: false), .page(skipped: "bad-offer"))
  }

  // MARK: the session calls

  func testOpenIsAPostWithTheTokenInTheHeaderAndNowhereElse() throws {
    let request = try XCTUnwrap(target().openRequest(intent: .play))
    XCTAssertEqual(request.httpMethod, "POST")
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example/addon/stream-broker/live-hls/12/session")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer \(secret)")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "application/json")
    let body = try XCTUnwrap(try JSONSerialization.jsonObject(with: try XCTUnwrap(request.httpBody)) as? [String: String])
    XCTAssertEqual(body, ["profile": "low", "intent": "play", "client": "nce"])
    XCTAssertFalse(request.url!.absoluteString.contains(secret))
  }

  func testTheHubBaseKeepsItsPathPrefixAndAClearOneIsRefused() throws {
    let prefixed = try XCTUnwrap(target(base: "https://hub.example/home/").openRequest(intent: .glance))
    XCTAssertEqual(prefixed.url?.absoluteString, "https://hub.example/home/addon/stream-broker/live-hls/12/session")
    XCTAssertNil(target(base: "http://hub.example").openRequest(intent: .play))
    XCTAssertNil(target(base: "http://hub.example").keepaliveRequest(sid: "abc"))
    XCTAssertNil(target(base: "http://hub.example").closeRequest(sid: "abc"))
  }

  func testKeepaliveIsAPatchAndCloseADeleteOfTheSameSession() throws {
    let keep = try XCTUnwrap(target().keepaliveRequest(sid: "abc123"))
    XCTAssertEqual(keep.httpMethod, "PATCH")
    XCTAssertEqual(keep.url?.absoluteString, "https://hub.example/addon/stream-broker/live-hls/12/session?sid=abc123")
    XCTAssertEqual(keep.value(forHTTPHeaderField: "Authorization"), "Bearer \(secret)")
    let close = try XCTUnwrap(target().closeRequest(sid: "abc123"))
    XCTAssertEqual(close.httpMethod, "DELETE")
    XCTAssertEqual(close.url, keep.url)
    XCTAssertNil(target().keepaliveRequest(sid: "abc&x=1"))
  }

  // MARK: what the hub answered to the open

  func testAnOpenedSessionGivesThePlaylistUnderTheHubBaseAndAThirdOfTheKeepalive() {
    let result = LiveHls.opened(response(200, sessionJSON()), target: target(base: "https://hub.example/home"))
    XCTAssertEqual(
      result,
      .opened(
        LiveHls.Session(
          sid: "abc123",
          playlist: URL(string: "https://hub.example/home/addon/stream-broker/live-hls-media/12/\(mediaToken)/index.m3u8")!,
          keepalive: 5)))
  }

  func testTheKeepaliveIntervalIsBounded() {
    XCTAssertEqual(LiveHls.keepaliveInterval(ms: 15_000), 5)
    XCTAssertEqual(LiveHls.keepaliveInterval(ms: 1_000), 2)
    XCTAssertEqual(LiveHls.keepaliveInterval(ms: 600_000), 10)
  }

  func testAPlaylistThatIsNotThisCamerasMediaPathIsABadBody() {
    for url in [
      "https://evil.example/index.m3u8", "/addon/stream-broker/live-hls-media/13/\(mediaToken)/index.m3u8",
      "/addon/stream-broker/live-hls-media/12/short/index.m3u8",
      "/addon/stream-broker/live-hls-media/12/\(mediaToken)/index.m3u8?x=1", "//evil.example/index.m3u8",
    ] {
      XCTAssertEqual(LiveHls.opened(response(200, sessionJSON(url: url)), target: target()), .refused("bad-body"), url)
    }
    XCTAssertEqual(LiveHls.opened(response(200, sessionJSON(sid: "a b")), target: target()), .refused("bad-body"))
    XCTAssertEqual(LiveHls.opened(response(200, sessionJSON(keepaliveMs: 0)), target: target()), .refused("bad-body"))
    XCTAssertEqual(LiveHls.opened(response(200, "not json"), target: target()), .refused("bad-body"))
  }

  func testARefusalIsItsStatusAndTheHubsOwnWordNeverAnythingElseItWrote() {
    XCTAssertEqual(LiveHls.opened(response(nil), target: target()), .refused("network"))
    XCTAssertEqual(
      LiveHls.opened(response(503, #"{"reason":"capacity","retryAfterS":10}"#), target: target()),
      .refused("http-503-capacity"))
    XCTAssertEqual(LiveHls.opened(response(401, #"{"reason":"expired"}"#), target: target()), .refused("http-401-expired"))
    XCTAssertEqual(
      LiveHls.opened(response(403, #"{"error":"Share token not accepted here"}"#), target: target()), .refused("http-403"))
    XCTAssertEqual(
      LiveHls.opened(response(503, #"{"reason":"https://hub.example/secret"}"#), target: target()), .refused("http-503"))
  }

  func testAKeepaliveAnswerEndsTheSessionOnlyWhenTheHubSaysItIsOver() {
    XCTAssertEqual(LiveHls.keepalive(response(200, sessionJSON())), .alive)
    XCTAssertEqual(LiveHls.keepalive(response(410, #"{"reason":"session-gone"}"#)), .gone("http-410-session-gone"))
    XCTAssertEqual(LiveHls.keepalive(response(401, #"{"reason":"expired"}"#)), .gone("http-401-expired"))
    XCTAssertEqual(LiveHls.keepalive(response(404)), .gone("http-404"))
    XCTAssertEqual(LiveHls.keepalive(response(nil)), .unknown)
    XCTAssertEqual(LiveHls.keepalive(response(503, #"{"reason":"producer-failed"}"#)), .unknown)
  }

  // MARK: one attempt, from the open to its end

  private let session = LiveHls.Session(sid: "s1", playlist: URL(string: "https://hub.example/p/index.m3u8")!, keepalive: 5)

  private func mark(_ step: String, _ detail: [String: String] = [:]) -> LiveHlsAttempt.Effect {
    .mark(step: step, detail: detail)
  }

  func testAnOpenThatPlaysMarksEveryStepAndStartsTheKeepaliveAtTheFirstPicture() {
    var attempt = LiveHlsAttempt()
    XCTAssertEqual(attempt.handle(.start), [mark("hls-session-start"), .open])
    XCTAssertEqual(attempt.handle(.opened(session)), [mark("hls-session-end"), .play(session.playlist)])
    XCTAssertEqual(attempt.handle(.playlist), [mark("hls-playlist")])
    XCTAssertEqual(attempt.handle(.playlist), [])
    XCTAssertEqual(attempt.handle(.firstPart), [mark("hls-first-part")])
    XCTAssertEqual(attempt.handle(.firstPart), [])
    XCTAssertEqual(
      attempt.handle(.firstPicture(width: 640, height: 360)),
      [mark("first-frame", ["width": "640", "height": "360"]), .keepalive(every: 5)])
    XCTAssertEqual(attempt.handle(.firstPicture(width: 640, height: 360)), [])
    XCTAssertEqual(attempt.phase, .playing(sid: "s1"))
    // The bounded wait was for a first picture: it has nothing to say once there is one.
    XCTAssertEqual(attempt.handle(.deadline), [])
  }

  func testNoKeepaliveBeforeTheFirstPicture() {
    var attempt = LiveHlsAttempt()
    var effects = attempt.handle(.start) + attempt.handle(.opened(session))
    effects += attempt.handle(.playlist) + attempt.handle(.firstPart)
    XCTAssertFalse(effects.contains { if case .keepalive = $0 { return true } else { return false } })
  }

  func testARefusedSessionFallsBackOnceWithItsReasonAndHasNothingToClose() {
    var attempt = LiveHlsAttempt()
    _ = attempt.handle(.start)
    XCTAssertEqual(
      attempt.handle(.refused("http-503-capacity")),
      [
        mark("failure", ["step": "hls-session", "reason": "http-503-capacity"]), .releasePlayer,
        mark("hls-fallback", ["reason": "http-503-capacity", "at": "session"]), .fallBack(reason: "http-503-capacity"),
      ])
    XCTAssertEqual(attempt.phase, .over)
    XCTAssertEqual(attempt.handle(.refused("network")), [])
    XCTAssertEqual(attempt.handle(.deadline), [])
  }

  func testAPlayerFailureBeforeThePictureClosesTheSessionAndFallsBack() {
    var attempt = LiveHlsAttempt()
    _ = attempt.handle(.start)
    _ = attempt.handle(.opened(session))
    XCTAssertEqual(
      attempt.handle(.playerFailed("player-11850")),
      [
        mark("failure", ["step": "hls-player", "reason": "player-11850"]), .releasePlayer, .close(sid: "s1"),
        mark("hls-fallback", ["reason": "player-11850", "at": "player"]), .fallBack(reason: "player-11850"),
      ])
    XCTAssertEqual(attempt.handle(.playerFailed("player-11850")), [])
  }

  func testTheBoundedWaitNamesHowFarTheOpenGot() {
    func reasonAfter(_ events: [LiveHlsAttempt.Event]) -> String? {
      var attempt = LiveHlsAttempt()
      _ = attempt.handle(.start)
      for event in events { _ = attempt.handle(event) }
      for effect in attempt.handle(.deadline) { if case .fallBack(let reason) = effect { return reason } }
      return nil
    }
    XCTAssertEqual(reasonAfter([]), "timeout-session")
    XCTAssertEqual(reasonAfter([.opened(session)]), "timeout-playlist")
    XCTAssertEqual(reasonAfter([.opened(session), .playlist]), "timeout-first-part")
    XCTAssertEqual(reasonAfter([.opened(session), .playlist, .firstPart]), "timeout-first-picture")
  }

  func testATimeoutWithASessionClosesItAndOneWithoutDoesNot() {
    var waiting = LiveHlsAttempt()
    _ = waiting.handle(.start)
    XCTAssertFalse(waiting.handle(.deadline).contains(.close(sid: "s1")))
    var loading = LiveHlsAttempt()
    _ = loading.handle(.start)
    _ = loading.handle(.opened(session))
    XCTAssertTrue(loading.handle(.deadline).contains(.close(sid: "s1")))
  }

  func testASessionThatOpensAfterTheAttemptEndedIsClosedAndNeverPlayed() {
    for ending in [LiveHlsAttempt.Event.deadline, .closed] {
      var attempt = LiveHlsAttempt()
      _ = attempt.handle(.start)
      _ = attempt.handle(ending)
      XCTAssertEqual(attempt.handle(.opened(session)), [.close(sid: "s1")])
    }
  }

  func testClosingThePaneStopsTheKeepaliveAndClosesTheSessionWithoutAFallBack() {
    var playing = LiveHlsAttempt()
    _ = playing.handle(.start)
    _ = playing.handle(.opened(session))
    _ = playing.handle(.firstPicture(width: nil, height: nil))
    XCTAssertEqual(playing.handle(.closed), [.stopKeepalive, .close(sid: "s1")])
    XCTAssertEqual(playing.handle(.closed), [])
    var opening = LiveHlsAttempt()
    _ = opening.handle(.start)
    XCTAssertEqual(opening.handle(.closed), [])
  }

  func testAfterThePictureAFailureStillFallsBackAndStopsTheKeepalive() {
    var attempt = LiveHlsAttempt()
    _ = attempt.handle(.start)
    _ = attempt.handle(.opened(session))
    _ = attempt.handle(.firstPicture(width: nil, height: nil))
    let effects = attempt.handle(.playerFailed("player-11819"))
    XCTAssertEqual(effects.first, .stopKeepalive)
    XCTAssertTrue(effects.contains(.close(sid: "s1")))
    XCTAssertEqual(effects.last, .fallBack(reason: "player-11819"))
  }

  func testAKeepaliveTheHubRefusedEndsThePlaybackAndAnUnansweredOneDoesNot() {
    var attempt = LiveHlsAttempt()
    _ = attempt.handle(.start)
    _ = attempt.handle(.opened(session))
    _ = attempt.handle(.firstPicture(width: nil, height: nil))
    XCTAssertEqual(attempt.handle(.keepalive(.alive)), [])
    XCTAssertEqual(attempt.handle(.keepalive(.unknown)), [])
    let effects = attempt.handle(.keepalive(.gone("http-401-expired")))
    XCTAssertEqual(effects.first, .stopKeepalive)
    // A refused token says nothing about the session: it is closed, so the remux does not wait for it to idle out.
    XCTAssertTrue(effects.contains(.close(sid: "s1")))
    XCTAssertEqual(effects.last, .fallBack(reason: "http-401-expired"))
  }

  // MARK: the timeline of an HLS open

  func testAnHlsOpenAndAWebrtcOpenReadFromTheSameSummary() {
    let tap = Date(timeIntervalSince1970: 1_000)
    func at(_ ms: Int) -> Date { tap.addingTimeInterval(Double(ms) / 1000) }
    let timeline = LiveTimeline(tapAt: tap, deviceId: 12)
    timeline.transport = "hls"
    var attempt = LiveHlsAttempt()
    var summary: [String: String] = [:]
    let script: [(LiveHlsAttempt.Event, Int)] = [
      (.start, 100), (.opened(session), 400), (.playlist, 600), (.firstPart, 700),
      (.firstPicture(width: 640, height: 360), 900),
    ]
    _ = timeline.mark("show-live", at: at(50), detail: ["transport": "hls"])
    for (event, ms) in script {
      for effect in attempt.handle(event) {
        guard case .mark(let step, let detail) = effect else { continue }
        for line in timeline.mark(step, at: at(ms), detail: detail) where line.message == "live open summary" {
          summary = line.metadata
        }
      }
    }
    XCTAssertEqual(summary["outcome"], "playing")
    XCTAssertEqual(summary["transport"], "hls")
    XCTAssertEqual(summary["total"], "900")
    XCTAssertEqual(summary["t_hls_session_start"], "100")
    XCTAssertEqual(summary["t_hls_session_end"], "400")
    XCTAssertEqual(summary["hls_session_ms"], "300")
    XCTAssertEqual(summary["t_hls_playlist"], "600")
    XCTAssertEqual(summary["t_hls_first_part"], "700")
    XCTAssertEqual(summary["t_first_frame"], "900")
    XCTAssertEqual(summary["first_frame_width"], "640")
    XCTAssertEqual(summary["deviceId"], "12")
  }

  func testAFallBackIsOnTheSummaryOfThePageThatPlayedAfterIt() {
    let tap = Date(timeIntervalSince1970: 1_000)
    func at(_ ms: Int) -> Date { tap.addingTimeInterval(Double(ms) / 1000) }
    let timeline = LiveTimeline(tapAt: tap, deviceId: 12)
    timeline.transport = "hls"
    var attempt = LiveHlsAttempt()
    for effect in attempt.handle(.start) + attempt.handle(.refused("http-503-capacity")) {
      if case .mark(let step, let detail) = effect { _ = timeline.mark(step, at: at(300), detail: detail) }
    }
    timeline.transport = "webrtc"
    let lines = timeline.mark("first-frame", at: at(6_300))
    let summary = lines.last?.metadata ?? [:]
    XCTAssertEqual(summary["outcome"], "playing")
    XCTAssertEqual(summary["transport"], "webrtc")
    XCTAssertEqual(summary["hls_fallback_reason"], "http-503-capacity")
    XCTAssertEqual(summary["hls_fallback_at"], "session")
    XCTAssertEqual(summary["t_hls_fallback"], "300")
    XCTAssertEqual(summary["lastFailure"], "hls-session")
  }

  func testAWebrtcOpenThatWasNeverOfferedHlsNamesNoTransport() {
    let tap = Date(timeIntervalSince1970: 1_000)
    let timeline = LiveTimeline(tapAt: tap, deviceId: 12)
    let summary = timeline.mark("first-frame", at: tap.addingTimeInterval(1)).last?.metadata ?? [:]
    XCTAssertNil(summary["transport"])
  }

  // MARK: nothing secret in a line

  func testNoReasonWordCarriesTheTokenTheHostOrAPath() {
    var words: [String] = []
    for result in [
      LiveHls.opened(response(503, #"{"reason":"\#(secret)"}"#), target: target()),
      LiveHls.opened(response(200, sessionJSON(url: "https://hub.example/\(secret)")), target: target()),
      LiveHls.opened(response(nil), target: target()),
    ] {
      if case .refused(let word) = result { words.append(word) }
    }
    if case .gone(let word) = LiveHls.keepalive(response(401, #"{"reason":"hub.example \#(mediaToken)"}"#)) {
      words.append(word)
    }
    XCTAssertEqual(words.count, 4)
    for word in words {
      XCTAssertFalse(word.contains(secret), word)
      XCTAssertFalse(word.contains("hub.example"), word)
      XCTAssertFalse(word.contains(mediaToken), word)
      XCTAssertFalse(word.contains("/"), word)
    }
  }

  // MARK: what one notification decides (planning#1359 review)

  private let offer = LiveHls.Offer(sessionPath: "/addon/stream-broker/live-hls/12/session", profile: "low")
  private let asleep = "http-503-battery-asleep"

  func testAnOpenIsAGlanceUntilTheViewerTapsAndAPlayForEveryOpenAfter() {
    var use = LiveHlsUse()
    XCTAssertEqual(use.intent, .glance)
    XCTAssertFalse(use.tapped())
    XCTAssertEqual(use.intent, .play)
    // A pane redrawn after the tap (the open timeline was abandoned and its tap forgotten) is still the viewer's.
    XCTAssertEqual(use.intent, .play)
    XCTAssertFalse(use.tapped())
  }

  func testAGlanceRefusedAsleepDoesNotEndHlsAndTheTapOpensItOnceWithPlay() {
    var use = LiveHlsUse()
    XCTAssertEqual(use.fellBack(reason: asleep, intent: .glance), .page)
    XCTAssertFalse(use.latched)
    XCTAssertEqual(use.route(.hls(offer), pass: pass(), now: Date(timeIntervalSince1970: 0), canAskFresh: false), .hls(target()))
    XCTAssertTrue(use.tapped(), "the tap opens the live view again")
    XCTAssertEqual(use.intent, .play)
    XCTAssertFalse(use.tapped(), "once")
    // The camera could not be woken either: now it is the page until another notification.
    XCTAssertEqual(use.fellBack(reason: asleep, intent: .play), .page)
    XCTAssertTrue(use.latched)
    XCTAssertEqual(
      use.route(.hls(offer), pass: pass(), now: Date(timeIntervalSince1970: 0), canAskFresh: false),
      .page(skipped: "fell-back"))
    XCTAssertFalse(use.tapped())
  }

  func testATapThatCameWhileTheGlanceWasOpenIsHonouredWhenItIsRefused() {
    var use = LiveHlsUse()
    XCTAssertFalse(use.tapped())
    XCTAssertEqual(use.fellBack(reason: asleep, intent: .glance), .reopen)
    XCTAssertFalse(use.latched)
  }

  func testAnyOtherFallBackEndsHlsForTheNotification() {
    for reason in ["http-503-capacity", "timeout-playlist", "player-11850", "network"] {
      var use = LiveHlsUse()
      XCTAssertEqual(use.fellBack(reason: reason, intent: .glance), .page, reason)
      XCTAssertTrue(use.latched, reason)
      XCTAssertFalse(use.tapped(), reason)
    }
  }

  func testARefusedTokenNeverFallsBackToThePageBuiltOnIt() {
    for reason in ["http-401", "http-401-expired", "http-401-invalid"] {
      var use = LiveHlsUse()
      XCTAssertEqual(use.fellBack(reason: reason, intent: .play), .freshPage, reason)
      XCTAssertTrue(use.latched)
    }
    var use = LiveHlsUse()
    XCTAssertEqual(use.fellBack(reason: "http-410-session-gone", intent: .play), .page)
    XCTAssertFalse(LiveHls.tokenRefused("http-4010"))
  }

  func testAPassAboutToExpireIsRenewedOnceBeforeHlsStartsOnIt() {
    let late = Date(timeIntervalSince1970: 2_000 - LiveHls.minimumPassLife + 1)
    let early = Date(timeIntervalSince1970: 2_000 - LiveHls.minimumPassLife - 1)
    var use = LiveHlsUse()
    XCTAssertEqual(use.route(.hls(offer), pass: pass(), now: early, canAskFresh: true), .hls(target()))
    XCTAssertEqual(use.route(.hls(offer), pass: pass(), now: late, canAskFresh: true), .refresh)
    // The fresh one could not be had (or is as short): HLS starts on what there is, it does not ask again.
    XCTAssertEqual(use.route(.hls(offer), pass: pass(), now: late, canAskFresh: true), .hls(target()))
    var plain = LiveHlsUse()
    XCTAssertEqual(plain.route(.hls(offer), pass: pass(), now: late, canAskFresh: false), .hls(target()))
    // The page never needs it.
    XCTAssertEqual(plain.route(.page(skipped: nil), pass: pass(), now: late, canAskFresh: true), .page(skipped: nil))
  }

  func testAnOfferReadBackWithAPassIsCheckedAgainstThatPassesCamera() {
    let other = LivePass(
      shareToken: secret, embedURL: "https://hub.example/viewer/embed", expiresAt: Date(timeIntervalSince1970: 2_000),
      hubBase: URL(string: "https://hub.example")!, deviceID: 13, hls: offer)
    XCTAssertEqual(LiveHls.route(.hls(offer), pass: other, fellBack: false), .page(skipped: "bad-offer"))
    XCTAssertEqual(
      LiveHls.route(.hls(LiveHls.Offer(sessionPath: sessionPath, profile: "4k")), pass: pass(), fellBack: false),
      .page(skipped: "bad-offer"))
    // The cached outcome goes through the same check.
    XCTAssertEqual(LiveHls.route(LiveGrant.Outcome.cached(other).transport, pass: other, fellBack: false), .page(skipped: "bad-offer"))
  }

  func testAHubAddressTheSessionCallsCannotUseHasItsOwnReason() {
    let clear = LivePass(
      shareToken: secret, embedURL: "http://192.0.2.4/viewer/embed", expiresAt: Date(timeIntervalSince1970: 2_000),
      hubBase: URL(string: "http://192.0.2.4")!, deviceID: 12, hls: offer)
    XCTAssertEqual(LiveHls.route(.hls(offer), pass: clear, fellBack: false), .page(skipped: "bad-hub-address"))
    XCTAssertNotEqual(LiveHls.badHubAddress, "bad-request")
  }

  func testAFallBackReleasesThePlayerThenTheSessionThenLoadsWhatReplacesIt() {
    var attempt = LiveHlsAttempt()
    _ = attempt.handle(.start)
    _ = attempt.handle(.opened(session))
    _ = attempt.handle(.firstPicture(width: nil, height: nil))
    let effects = attempt.handle(.keepalive(.gone("http-401")))
    let release = effects.firstIndex(of: .releasePlayer)
    let close = effects.firstIndex(of: .close(sid: "s1"))
    let page = effects.firstIndex(of: .fallBack(reason: "http-401"))
    XCTAssertNotNil(release)
    XCTAssertNotNil(close)
    XCTAssertEqual(page, effects.count - 1)
    if let release, let close, let page { XCTAssertTrue(release < close && close < page) }
  }

  func testANormalCloseOrMuteIsInfoAndEveryLineNamesItsCamera() {
    XCTAssertEqual(LiveHls.closeLine(status: 204, deviceId: 12).level, .info)
    XCTAssertEqual(LiveHls.closeLine(status: 204, deviceId: 12).deviceId, 12)
    XCTAssertEqual(LiveHls.closeLine(status: nil, deviceId: 12).level, .warning)
    XCTAssertEqual(LiveHls.closeLine(status: 401, deviceId: 12).level, .warning)
    XCTAssertEqual(LiveHls.soundLine(muted: true, deviceId: 12).level, .info)
    XCTAssertEqual(LiveHls.soundLine(muted: false, deviceId: 12).level, .info)
    XCTAssertEqual(LiveHls.fallBackLine(reason: "timeout-playlist", intent: .play, deviceId: 12).level, .warning)
    XCTAssertEqual(LiveHls.fallBackLine(reason: asleep, intent: .glance, deviceId: 12).level, .info)
    XCTAssertEqual(LiveHls.fallBackLine(reason: asleep, intent: .play, deviceId: 12).level, .warning)
    XCTAssertEqual(LiveHls.fallBackLine(reason: asleep, intent: .play, deviceId: 12).deviceId, 12)
  }

  // MARK: a picture that stops after it played (planning#1359, second review)

  private func playing() -> LiveHlsAttempt {
    var attempt = LiveHlsAttempt()
    _ = attempt.handle(.start)
    _ = attempt.handle(.opened(session))
    _ = attempt.handle(.firstPicture(width: nil, height: nil))
    return attempt
  }

  func testAPauseNobodyAskedForIsUndoneAndTheStallEndsOnceThePictureHasHeld() {
    var attempt = playing()
    XCTAssertEqual(attempt.handle(.playback(.playing)), [])
    XCTAssertEqual(attempt.handle(.playback(.paused)), [.resume, .armStall(after: LiveHls.stallTimeout)])
    // Still paused when the interruption ends: started again, the same wait runs on.
    XCTAssertEqual(attempt.handle(.playback(.paused)), [.resume])
    XCTAssertEqual(attempt.handle(.playback(.waiting)), [])
    XCTAssertEqual(attempt.handle(.playback(.playing)), [.armSteady(after: LiveHls.steadyAfter)])
    XCTAssertEqual(attempt.handle(.steady), [.disarmStall])
    // A wait that was disarmed and fires late changes nothing.
    XCTAssertEqual(attempt.handle(.stallDeadline), [])
    XCTAssertEqual(attempt.handle(.steady), [])
    XCTAssertEqual(attempt.phase, .playing(sid: "s1"))
  }

  func testInterruptionsFarApartEachRecoverWithTheirOwnBound() {
    var attempt = playing()
    for _ in 0..<5 {
      XCTAssertEqual(attempt.handle(.playback(.paused)), [.resume, .armStall(after: LiveHls.stallTimeout)])
      XCTAssertEqual(attempt.handle(.playback(.playing)), [.armSteady(after: LiveHls.steadyAfter)])
      XCTAssertEqual(attempt.handle(.steady), [.disarmStall])
    }
    XCTAssertEqual(attempt.phase, .playing(sid: "s1"))
  }

  func testAPlayerThatStartsAndStopsInTurnsIsStillBoundedAndFallsBack() {
    var attempt = playing()
    XCTAssertEqual(attempt.handle(.playback(.paused)), [.resume, .armStall(after: LiveHls.stallTimeout)])
    // It never holds: every start is taken back before `steady`, and none of them ends the stall's bound.
    for _ in 0..<20 {
      XCTAssertEqual(attempt.handle(.playback(.playing)), [.armSteady(after: LiveHls.steadyAfter)])
      XCTAssertEqual(attempt.handle(.playback(.paused)), [.disarmSteady, .resume])
    }
    let effects = attempt.handle(.stallDeadline)
    XCTAssertEqual(effects.last, .fallBack(reason: "timeout-stall"))
    XCTAssertEqual(attempt.phase, .over)
  }

  func testAPictureBackWhenTheBoundRunsOutGetsOneChanceToHold() {
    var attempt = playing()
    _ = attempt.handle(.playback(.paused))
    _ = attempt.handle(.playback(.playing))
    XCTAssertEqual(attempt.handle(.stallDeadline), [], "playing right now: not a fallback yet")
    var held = attempt
    XCTAssertEqual(held.handle(.steady), [.disarmStall])
    XCTAssertEqual(held.phase, .playing(sid: "s1"))
    // It stops again instead: that was the chance.
    let effects = attempt.handle(.playback(.paused))
    XCTAssertEqual(effects.first, .disarmSteady)
    XCTAssertEqual(effects.last, .fallBack(reason: "timeout-stall"))
    XCTAssertEqual(attempt.phase, .over)
  }

  func testAPlayerWaitingForMediaIsLeftToItselfButBounded() {
    var attempt = playing()
    XCTAssertEqual(attempt.handle(.playback(.waiting)), [.armStall(after: LiveHls.stallTimeout)])
  }

  func testAPictureThatDoesNotComeBackFallsBackLikeAnyOtherFailure() {
    var attempt = playing()
    _ = attempt.handle(.playback(.paused))
    let effects = attempt.handle(.stallDeadline)
    XCTAssertEqual(effects.first, .stopKeepalive)
    XCTAssertTrue(effects.contains(.releasePlayer))
    XCTAssertTrue(effects.contains(.close(sid: "s1")))
    XCTAssertEqual(effects.last, .fallBack(reason: "timeout-stall"))
    XCTAssertEqual(attempt.phase, .over)
    XCTAssertEqual(attempt.handle(.playback(.paused)), [])
  }

  func testBeforeTheFirstPictureThePlayersStateIsTheOpenDeadlinesBusiness() {
    var attempt = LiveHlsAttempt()
    _ = attempt.handle(.start)
    _ = attempt.handle(.opened(session))
    XCTAssertEqual(attempt.handle(.playback(.paused)), [])
    XCTAssertEqual(attempt.handle(.playback(.waiting)), [])
    XCTAssertEqual(attempt.handle(.stallDeadline), [])
  }

  func testAnOpenTheHubOfferedHlsForAndThePageTookNamesItsTransportAndWhy() {
    let tap = Date(timeIntervalSince1970: 1_000)
    let skipped = LiveTimeline(tapAt: tap, deviceId: 12)
    skipped.transport = "webrtc"
    skipped.hlsSkipped = "fell-back"
    let summary = skipped.abandon(at: tap.addingTimeInterval(1))?.metadata
    XCTAssertEqual(summary?["transport"], "webrtc")
    XCTAssertEqual(summary?["hls_skipped"], "fell-back")
    let plain = LiveTimeline(tapAt: tap, deviceId: 12)
    XCTAssertNil(plain.abandon(at: tap.addingTimeInterval(1))?.metadata["hls_skipped"])
  }

  func testTheSpeakerButtonHasANameInBothLanguages() {
    XCTAssertEqual(MediaText.text(.soundOn, preferredLanguages: ["en-US"]), "Turn sound on")
    XCTAssertEqual(MediaText.text(.soundOff, preferredLanguages: ["en-US"]), "Turn sound off")
    XCTAssertEqual(MediaText.text(.soundOn, preferredLanguages: ["it-IT"]), "Attiva audio")
    XCTAssertEqual(MediaText.text(.soundOff, preferredLanguages: ["it-IT"]), "Disattiva audio")
  }
}
