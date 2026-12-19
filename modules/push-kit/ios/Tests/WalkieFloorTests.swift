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
      _ = floor.handle(.press(.group(102)))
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
    XCTAssertEqual(floor.handle(.listenEnded), [.finishListen])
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
    XCTAssertEqual(floor.handle(.listenEnded), [.finishListen])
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
