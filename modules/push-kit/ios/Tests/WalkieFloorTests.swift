import Foundation
import XCTest

@testable import PushKitCore

final class WalkieFloorTests: XCTestCase {
  private let url = URL(string: "wss://hub.example.test/x")!
  private var session: WalkieSession { WalkieSession(sessionId: "s-1", sendURL: url) }
  private func voice(_ id: String = "v-1") -> WalkieIncoming { WalkieIncoming(sessionId: id, speakerName: "Anna", listenURL: url) }

  func testAPressAsksForTheFloorAndAGrantStartsStreaming() {
    var floor = WalkieFloor()
    XCTAssertEqual(floor.handle(.press(.device(101))), [.startTalk(.device(101))])
    XCTAssertEqual(floor.phase, .requesting(.device(101), releasedEarly: false))
    XCTAssertEqual(floor.handle(.started(.started(session))), [.beginStreaming(session)])
    XCTAssertEqual(floor.phase, .talking(session))
    XCTAssertEqual(floor.handle(.release), [.stopStreaming(sessionId: "s-1")])
    XCTAssertEqual(floor.phase, .idle)
  }

  func testEveryRefusalEndsTheTalkWithItsReasonAndIsLogged() {
    for refusal: WalkieRefusal in [.busy, .unavailable, .noTarget, .noTransport] {
      var floor = WalkieFloor()
      _ = floor.handle(.press(.group("g-102")))
      let effects = floor.handle(.started(.refused(refusal)))
      XCTAssertEqual(floor.phase, .ended(.refused(refusal)))
      XCTAssertEqual(effects.count, 1)
      guard case .drop = effects[0] else { return XCTFail("a refusal must be logged") }
    }
  }

  func testAFingerLiftedBeforeTheGrantNeverStreams() {
    var floor = WalkieFloor()
    _ = floor.handle(.press(.device(101)))
    XCTAssertEqual(floor.handle(.release), [])
    let effects = floor.handle(.started(.started(session)))
    XCTAssertEqual(floor.phase, .idle)
    XCTAssertFalse(effects.contains(.beginStreaming(session)))
  }

  func testAnUnusableStartAnswerEndsTheTalk() {
    var floor = WalkieFloor()
    _ = floor.handle(.press(.device(101)))
    _ = floor.handle(.started(.failed("unreachable")))
    XCTAssertEqual(floor.phase, .ended(.failed("unreachable")))
    XCTAssertEqual(floor.handle(.acknowledge), [])
    XCTAssertEqual(floor.phase, .idle)
  }

  func testAVoiceOpensTheListenAndTheSpeakerLettingGoPlaysItOut() {
    var floor = WalkieFloor()
    XCTAssertEqual(floor.handle(.incoming(voice())), [.openListen(voice())])
    XCTAssertEqual(floor.phase, .receiving(voice()))
    XCTAssertEqual(floor.handle(.listenEnded()), [.finishListen])
    XCTAssertEqual(floor.phase, .ended(.remoteEnded))
  }

  func testAFailedListenClosesAtOnceAndIsLogged() {
    var floor = WalkieFloor()
    _ = floor.handle(.incoming(voice()))
    let effects = floor.handle(.listenFailed("reset"))
    XCTAssertEqual(effects.first, .closeListen)
    XCTAssertEqual(floor.phase, .ended(.listenFailed("reset")))
  }

  func testDoNotDisturbRefusesAVoiceAndIsLogged() {
    var floor = WalkieFloor(doNotDisturb: true)
    let effects = floor.handle(.incoming(voice()))
    XCTAssertEqual(floor.phase, .idle)
    XCTAssertEqual(effects.count, 1)
    guard case .drop(let why) = effects[0] else { return XCTFail("expected a logged drop") }
    XCTAssertTrue(why.contains("do not disturb"))
    _ = floor.handle(.setDoNotDisturb(false))
    XCTAssertEqual(floor.handle(.incoming(voice())), [.openListen(voice())])
  }

  func testDoNotDisturbDoesNotStopThisDeviceFromTalking() {
    var floor = WalkieFloor(doNotDisturb: true)
    XCTAssertEqual(floor.handle(.press(.device(101))), [.startTalk(.device(101))])
  }

  func testHalfDuplexNeitherSideBreaksIn() {
    var talking = WalkieFloor()
    _ = talking.handle(.press(.device(101)))
    _ = talking.handle(.started(.started(session)))
    guard case .drop = talking.handle(.incoming(voice())).first else { return XCTFail("a voice must not cut a talker") }
    XCTAssertEqual(talking.phase, .talking(session))

    var listening = WalkieFloor()
    _ = listening.handle(.incoming(voice()))
    guard case .drop = listening.handle(.press(.device(101))).first else { return XCTFail("a press must not cut a listener") }
    guard case .drop = listening.handle(.incoming(voice("v-2"))).first else { return XCTFail("a second voice is refused") }
    XCTAssertEqual(listening.phase, .receiving(voice()))
  }

  func testARedeliveredPushForTheLiveSessionIsADuplicate() {
    var floor = WalkieFloor()
    _ = floor.handle(.incoming(voice()))
    guard case .drop(let why) = floor.handle(.incoming(voice())).first else { return XCTFail("expected a drop") }
    XCTAssertTrue(why.contains("duplicate"))
  }

  func testASendThatBreaksStopsTheMicAndEndsTheTalk() {
    var floor = WalkieFloor()
    _ = floor.handle(.press(.device(101)))
    _ = floor.handle(.started(.started(session)))
    let effects = floor.handle(.sendFailed("closed"))
    XCTAssertEqual(effects.first, .stopStreaming(sessionId: "s-1"))
    XCTAssertEqual(floor.phase, .ended(.sendFailed("closed")))
  }

  // Hub behaviour after review (planning#1305)

  func testASecondSendSocketRefusedWith409ShowsBusyStopsTheMicAndNeverRetries() {
    var floor = WalkieFloor()
    _ = floor.handle(.press(.device(101)))
    _ = floor.handle(.started(.started(session)))
    let effects = floor.handle(.sendRejected(status: 409))
    XCTAssertEqual(floor.phase, .ended(.refused(.busy)))
    XCTAssertEqual(effects.first, .stopStreaming(sessionId: "s-1"))
    XCTAssertFalse(effects.contains(.startTalk(.device(101))), "a rejected send must not ask for the floor again")
    // The sockets keep failing after the first rejection: nothing more happens.
    guard case .drop = floor.handle(.sendRejected(status: 409)).first else { return XCTFail("a late failure is dropped") }
    XCTAssertEqual(floor.phase, .ended(.refused(.busy)))
  }

  func testAnotherSendStatusIsALostAudioNotBusy() {
    var floor = WalkieFloor()
    _ = floor.handle(.press(.device(101)))
    _ = floor.handle(.started(.started(session)))
    _ = floor.handle(.sendRejected(status: 502))
    XCTAssertEqual(floor.phase, .ended(.sendFailed("status 502")))
  }

  func testWalkieStartBusyAndNoTransportEndTheTalkWithoutOpeningAnything() {
    for refusal: WalkieRefusal in [.busy, .noTransport] {
      var floor = WalkieFloor()
      _ = floor.handle(.press(.device(101)))
      let effects = floor.handle(.started(.refused(refusal)))
      XCTAssertEqual(floor.phase, .ended(.refused(refusal)))
      XCTAssertFalse(effects.contains { if case .beginStreaming = $0 { return true } else { return false } })
      XCTAssertEqual(floor.handle(.acknowledge), [])
      XCTAssertEqual(floor.phase, .idle, "the next press is the user's, there is no retry loop")
    }
  }

  func testARevokedSessionStopsTheListenAtOnceWithoutANotice() {
    var floor = WalkieFloor()
    _ = floor.handle(.incoming(voice()))
    XCTAssertEqual(floor.handle(.listenEnded(reason: .revoked)), [.closeListen])
    XCTAssertEqual(floor.phase, .ended(.revoked))
    XCTAssertNil(WalkieText.notice(for: .revoked))
    var gate = WalkieEndGate()
    XCTAssertEqual(gate.ended(.revoked, playingTail: true), .revoked, "announced at once: there is no tail to wait for")
  }

  func testEveryOtherEndReasonLetsTheTailPlayOut() {
    for reason: WalkieEndReason in [.released, .idle, .max, .other("later")] {
      var floor = WalkieFloor()
      _ = floor.handle(.incoming(voice()))
      XCTAssertEqual(floor.handle(.listenEnded(reason: reason)), [.finishListen])
      XCTAssertEqual(floor.phase, .ended(.remoteEnded))
    }
  }

  func testARevokedListenTokenEndsQuietlyOnceAndNeverReopens() {
    for status in [401, 403] {
      var floor = WalkieFloor()
      _ = floor.handle(.incoming(voice()))
      let effects = floor.handle(.listenRejected(status: status))
      XCTAssertEqual(floor.phase, .ended(.revoked))
      XCTAssertTrue(effects.contains(.closeListen))
      XCTAssertFalse(effects.contains(.openListen(voice())), "a 401/403 must not reopen the socket")
      // The same failure delivered again (a retry storm would produce these): dropped, state unchanged.
      guard case .drop = floor.handle(.listenRejected(status: status)).first else { return XCTFail("expected a drop") }
      XCTAssertEqual(floor.phase, .ended(.revoked))
    }
  }

  func testAnotherListenStatusIsAFailedListenNotARevocation() {
    var floor = WalkieFloor()
    _ = floor.handle(.incoming(voice()))
    _ = floor.handle(.listenRejected(status: 503))
    XCTAssertEqual(floor.phase, .ended(.listenFailed("status 503")))
  }

  func testTheSilenceRuleGivesTheFirstFrameTenSecondsThenThreeOfIdle() {
    var rule = WalkieSilenceRule(startedAtMs: 0)
    XCTAssertEqual(rule.verdict(atMs: 9_999), .live, "before the first frame the attach grace applies, not the 3 s idle")
    XCTAssertEqual(rule.verdict(atMs: 10_000), .idle)
    rule.frame(atMs: 9_000)
    XCTAssertEqual(rule.verdict(atMs: 11_999), .live)
    XCTAssertEqual(rule.verdict(atMs: 12_000), .idle)
    rule.frame(atMs: 59_000)
    XCTAssertEqual(rule.verdict(atMs: 59_999), .live)
    XCTAssertEqual(rule.verdict(atMs: 60_000), .max)
  }

  func testAFinishedSilenceRuleNeverCallsTheDrainingTailIdleOrMax() {
    var rule = WalkieSilenceRule(startedAtMs: 0)
    rule.frame(atMs: 1_000)
    XCTAssertEqual(rule.verdict(atMs: 20_000), .idle)
    rule.finish()
    XCTAssertEqual(rule.verdict(atMs: 20_000), .live)
    XCTAssertEqual(rule.verdict(atMs: 90_000), .live)
  }

  func testTheSendFailureLatchReportsOnceNoMatterHowManyFramesFail() {
    var latch = WalkieFailureLatch()
    var callbacks = 0
    for _ in 0..<50 where latch.trip() { callbacks += 1 }
    XCTAssertEqual(callbacks, 1)
    XCTAssertTrue(latch.tripped)
    latch.reset()
    XCTAssertTrue(latch.trip(), "a reopened socket reports its own first failure")
  }

  func testAbortStopsWhateverRuns() {
    var talking = WalkieFloor()
    _ = talking.handle(.press(.device(101)))
    _ = talking.handle(.started(.started(session)))
    XCTAssertEqual(talking.handle(.abort), [.stopStreaming(sessionId: "s-1")])
    var listening = WalkieFloor()
    _ = listening.handle(.incoming(voice()))
    XCTAssertEqual(listening.handle(.abort), [.closeListen])
    XCTAssertEqual(listening.phase, .idle)
  }

  func testAbortAfterAnEndedListenStillClosesTheTailAndTheSocket() {
    var floor = WalkieFloor()
    _ = floor.handle(.incoming(voice()))
    XCTAssertEqual(floor.handle(.listenEnded()), [.finishListen])
    XCTAssertEqual(floor.handle(.abort), [.closeListen])
    XCTAssertEqual(floor.phase, .idle)
  }

  func testARemoteEndWaitsForTheTailBeforeItIsAnnounced() {
    var gate = WalkieEndGate()
    XCTAssertNil(gate.ended(.remoteEnded, playingTail: true))
    XCTAssertEqual(gate.drained(), .remoteEnded)
    XCTAssertNil(gate.drained())
  }

  func testEveryOtherEndIsAnnouncedAtOnceAndAnAbortedTailIsNeverAnnounced() {
    var gate = WalkieEndGate()
    XCTAssertEqual(gate.ended(.listenFailed("x"), playingTail: true), .listenFailed("x"))
    XCTAssertEqual(gate.ended(.remoteEnded, playingTail: false), .remoteEnded)
    _ = gate.ended(.remoteEnded, playingTail: true)
    gate.discard()
    XCTAssertNil(gate.drained())
  }

  func testTheNoticeForEachEndIsTranslatedAndTheSpeakerLettingGoNeedsNone() {
    XCTAssertEqual(WalkieText.notice(for: .refused(.busy), preferredLanguages: ["it"]), "Qualcuno sta già parlando")
    XCTAssertEqual(WalkieText.notice(for: .refused(.noTransport), preferredLanguages: ["en"]), "This device can't be reached right now")
    XCTAssertNil(WalkieText.notice(for: .remoteEnded))
    XCTAssertEqual(WalkieText.callTitle(speaker: "Anna", preferredLanguages: ["it"]), "Walkie-talkie · Anna")
    XCTAssertEqual(WalkieText.callTitle(speaker: nil, preferredLanguages: ["en"]), "Walkie-talkie · Someone")
  }
}
