import XCTest

import LiveCallCarriers
import LiveCallCore

@testable import LiveCallOwner

/// The owner of an answered call, with a clock, a carrier, an audio and a hub of the test's own. What they were asked,
/// and what the call said, is one list in the order it happened.
final class LiveCallTests: XCTestCase {
  // MARK: 1. Nothing before both the answer and the activation

  func testNothingPlaysAndNoTapExistsBeforeBothTheAnswerAndTheActivation() {
    for isAnswerFirst in [true, false] {
      let phone = Phone()
      phone.ring()
      phone.call.setMuted(false)
      isAnswerFirst ? phone.call.answer() : phone.call.systemActivated()
      phone.hubOpens()
      phone.config()
      phone.sound(frames: 5)
      XCTAssertEqual(phone.audio.starts, 0, "\(isAnswerFirst)")
      XCTAssertEqual(phone.audio.played, [], "\(isAnswerFirst)")
      XCTAssertFalse(phone.audio.hasTap, "\(isAnswerFirst)")
      XCTAssertFalse(phone.log.contains("mic open"))
      isAnswerFirst ? phone.call.systemActivated() : phone.call.answer()
      phone.hubOpens()
      XCTAssertEqual(phone.audio.starts, 1)
      XCTAssertTrue(phone.audio.hasTap)
      phone.config()
      phone.sound(frames: 5)
      XCTAssertFalse(phone.audio.played.isEmpty)
      XCTAssertEqual(phone.call.status.state, .live)
    }
  }

  func testTheStatesOfACallThatGoesWell() {
    let phone = Phone()
    phone.call.prepare(camera: 42, hub: phone.hub.access)
    XCTAssertEqual(phone.call.status, LiveCallStatus(state: .preparing))
    phone.greet()
    XCTAssertEqual(phone.call.status.state, .ringing)
    XCTAssertFalse(phone.log.contains("send open"))
    phone.call.answer()
    XCTAssertEqual(phone.call.status.state, .connecting)
    phone.call.systemActivated()
    phone.hubOpens()
    phone.config()
    phone.sound(frames: 4)
    XCTAssertEqual(phone.states, [.ringing, .connecting, .live])
    XCTAssertTrue(phone.call.status.isMuted)
    XCTAssertFalse(phone.audio.hasTap)
  }

  func testTheMicrophoneIsOpenedByTheFirstUnmuteAndKeptWhileMutedLater() {
    let phone = Phone.live()
    XCTAssertFalse(phone.audio.hasTap)
    phone.talk()
    XCTAssertTrue(phone.audio.hasTap)
    XCTAssertFalse(phone.call.status.isMuted)
    phone.speak()
    XCTAssertEqual(phone.voices.last?.first, MuLaw.encode(9000))
    phone.call.setMuted(true)
    phone.speak()
    XCTAssertTrue(phone.audio.hasTap)
    XCTAssertEqual(phone.voices.last?.first, MuLaw.silence)
    XCTAssertEqual(phone.voices.count, 2)
    XCTAssertEqual(phone.log.filter { $0 == "mic open" }.count, 1)
  }

  func testWithoutPermissionTheVisitorIsHeardAndItSaysSo() {
    let phone = Phone.live()
    phone.audio.microphone = .denied
    phone.call.setMuted(false)
    XCTAssertTrue(phone.call.status.isMicrophoneDenied)
    XCTAssertTrue(phone.call.status.isMuted)
    XCTAssertFalse(phone.log.contains("ask talk"))
    let before = phone.audio.played.count
    phone.sound(frames: 5)
    XCTAssertGreaterThan(phone.audio.played.count, before)
    XCTAssertEqual(phone.call.status.state, .live)
  }

  // MARK: 2. The system or the hub that says nothing

  func testAMissingActivationEndsTheCallAfterTwoSeconds() {
    let phone = Phone()
    phone.ring()
    phone.call.answer()
    phone.hubOpens()
    phone.clock.advance(1999)
    XCTAssertEqual(phone.call.status.state, .connecting)
    phone.clock.advance(1)
    XCTAssertEqual(phone.call.status.state, .ended(.audioUnavailable))
    XCTAssertEqual(phone.audio.starts, 0)
  }

  func testNoSoundThreeSecondsAfterTheAnswerEndsTheCall() {
    let phone = Phone()
    phone.ring()
    phone.call.answer()
    phone.hubOpens()
    phone.clock.advance(1500)
    phone.call.systemActivated()
    phone.clock.advance(1499)
    XCTAssertEqual(phone.call.status.state, .connecting)
    phone.clock.advance(1)
    XCTAssertEqual(phone.call.status.state, .ended(.failed))
    XCTAssertEqual(phone.audio.stops, 1)
  }

  func testAnEngineThatDoesNotStartEndsTheCall() {
    let phone = Phone()
    phone.audio.isStartable = false
    phone.ring()
    phone.call.answer()
    phone.call.systemActivated()
    XCTAssertEqual(phone.call.status.state, .ended(.audioUnavailable))
  }

  // MARK: 3. The end

  private static let farewell = ["mic close", "send talk.stop", "send close", "send bye", "close 1000", "audio stop"]

  func testTheEndGivesEverythingBackInOrderAndOnce() {
    let phone = Phone.live()
    phone.talk()
    phone.log.removeAll()
    phone.call.end(.hungUp)
    phone.call.end(.hungUp)
    phone.call.end(.cancelled)
    XCTAssertEqual(phone.log, Self.farewell + ["state ended"])
    XCTAssertEqual(phone.call.status.state, .ended(.hungUp))
  }

  func testAfterTheEndNothingDoesAnything() {
    let phone = Phone.live()
    phone.talk()
    phone.call.end(.cancelled)
    phone.log.removeAll()
    phone.call.answer()
    phone.call.systemDeactivated()
    phone.call.systemActivated()
    phone.call.setMuted(true)
    phone.call.setMuted(false)
    phone.call.setRoute(.speaker)
    phone.call.prepare(camera: 7, hub: phone.hub.access)
    phone.speak()
    phone.sound(frames: 3)
    phone.audio.events?(.changed)
    phone.carrier.drop()
    phone.clock.advance(700_000)
    XCTAssertEqual(phone.log, [])
    XCTAssertEqual(phone.call.status.state, .ended(.cancelled))
    XCTAssertEqual(phone.hub.dials, 1)
  }

  func testTheEndFromEveryState() {
    let steps: [(String, (Phone) -> Void)] = [
      ("new", { _ in }),
      ("preparing", { $0.call.prepare(camera: 42, hub: $0.hub.access) }),
      ("ringing", { $0.ring() }),
      ("answered", { $0.ring(); $0.call.answer() }),
      ("activated only", { $0.ring(); $0.call.systemActivated() }),
      ("connecting", { $0.ring(); $0.call.answer(); $0.call.systemActivated() }),
      ("live", { $0.answerAndHear() }),
      ("talking", { $0.answerAndHear(); $0.talk() }),
      ("interrupted", { $0.answerAndHear(); $0.talk(); $0.call.systemDeactivated() }),
      ("reconnecting", { $0.answerAndHear(); $0.talk(); $0.carrier.drop() }),
    ]
    for (name, step) in steps {
      let phone = Phone()
      step(phone)
      phone.call.end(.hungUp)
      phone.call.end(.cancelled)
      phone.clock.advance(20_000)
      XCTAssertEqual(phone.call.status.state, .ended(.hungUp), name)
      XCTAssertEqual(phone.audio.stops, phone.audio.starts, name)
      XCTAssertLessThanOrEqual(phone.audio.stops, 1, name)
      XCTAssertFalse(phone.audio.hasTap, name)
      XCTAssertTrue(phone.hub.carriers.allSatisfy(\.isClosed), name)
      XCTAssertEqual(phone.log.filter { $0 == "state ended" }.count, 1, name)
    }
  }

  func testTheFirstCauseWins() {
    let hubFirst = Phone.live()
    hubFirst.hubSays(#"{"t":"bye","reason":"access-changed"}"#)
    hubFirst.call.end(.hungUp)
    XCTAssertEqual(hubFirst.call.status.state, .ended(.hub(.goodbye("access-changed"))))
    XCTAssertEqual(hubFirst.audio.stops, 1)

    let personFirst = Phone.live()
    personFirst.call.end(.hungUp)
    personFirst.hubSays(#"{"t":"bye","reason":"access-changed"}"#)
    XCTAssertEqual(personFirst.call.status.state, .ended(.hungUp))

    // Two deadlines that passed at once: the longer story.
    let both = Phone.live()
    both.carrier.drop()
    both.clock.jump(700_000)
    both.call.setMuted(true)
    XCTAssertEqual(both.call.status.state, .ended(.tooLong))
  }

  func testNothingFollowsAnEndThatHappensAmongOtherDueWork() {
    let phone = Phone.live()
    phone.carrier.drop()
    phone.audio.events?(.changed)
    phone.audio.isStartable = false
    // The rebuild that fails and the next dial are both due.
    phone.clock.jump(2000)
    phone.call.setRoute(.speaker)
    XCTAssertEqual(phone.call.status.state, .ended(.audioUnavailable))
    XCTAssertEqual(phone.hub.dials, 1)
    XCTAssertEqual(phone.audio.stops, 1)
  }

  func testTheWordsOfTheHubThatEndACall() {
    let cases: [(String, LiveCallEnd)] = [
      (#"{"t":"ended","stream":1,"reason":"source-lost"}"#, .hub(.ended("source-lost"))),
      (#"{"t":"refused","stream":1,"command":"open","reason":"scope"}"#, .hub(.refused("scope"))),
    ]
    for (text, end) in cases {
      let phone = Phone.live()
      phone.hubSays(text)
      XCTAssertEqual(phone.call.status.state, .ended(end), text)
      XCTAssertEqual(phone.audio.stops, 1)
    }
    let old = Phone()
    old.call.prepare(camera: 42, hub: old.hub.access)
    old.clock.settle()
    old.carrier.emit(.opened)
    old.hubSays(#"{"t":"welcome","limits":{"streams":4},"features":["sound","talk"]}"#)
    XCTAssertEqual(old.call.status.state, .ended(.hub(.hubTooOld)))
  }

  // MARK: 4. The link

  func testALostLinkIsDialledAgainAndComesBackMuted() {
    let phone = Phone.live()
    phone.talk()
    let first = phone.carrier
    phone.log.removeAll()
    first.drop()
    XCTAssertEqual(phone.call.status.state, .reconnecting)
    XCTAssertTrue(phone.call.status.isMuted)
    XCTAssertFalse(phone.audio.hasTap)
    XCTAssertTrue(phone.log.contains("mic close"))
    XCTAssertFalse(phone.log.contains("audio stop"))
    phone.call.setMuted(false)
    XCTAssertFalse(phone.audio.hasTap)
    XCTAssertTrue(phone.call.status.isMuted)
    phone.clock.advance(1000)
    XCTAssertEqual(phone.hub.dials, 2)
    XCTAssertFalse(phone.carrier === first)
    phone.greet()
    XCTAssertTrue(phone.log.contains("send open"))
    phone.hubOpens()
    XCTAssertEqual(phone.call.status.state, .reconnecting)
    phone.config()
    phone.sound(frames: 4)
    XCTAssertEqual(phone.call.status.state, .live)
    XCTAssertTrue(phone.call.status.isMuted)
    XCTAssertFalse(phone.log.contains("ask talk"))
    phone.clock.advance(20_000)
    XCTAssertEqual(phone.call.status.state, .live)
    phone.talk()
    XCTAssertTrue(phone.audio.hasTap)
  }

  func testALinkThatDoesNotComeBackEndsTheCallAfterTenSeconds() {
    let phone = Phone.live()
    phone.hub.isRefusing = true
    phone.carrier.drop()
    phone.clock.advance(9999)
    XCTAssertEqual(phone.call.status.state, .reconnecting)
    XCTAssertGreaterThan(phone.hub.dials, 5)
    XCTAssertLessThanOrEqual(phone.hub.dials, 12)
    phone.clock.advance(1)
    XCTAssertEqual(phone.call.status.state, .ended(.connectionLost))
    XCTAssertEqual(phone.audio.stops, 1)
  }

  func testHangingUpWhileItReconnects() {
    let phone = Phone.live()
    phone.carrier.drop()
    phone.call.end(.hungUp)
    let dials = phone.hub.dials
    phone.clock.advance(20_000)
    XCTAssertEqual(phone.call.status.state, .ended(.hungUp))
    XCTAssertEqual(phone.hub.dials, dials)
    XCTAssertEqual(phone.audio.stops, 1)
    XCTAssertTrue(phone.hub.carriers.allSatisfy(\.isClosed))
  }

  func testADeadLineFoundByThePingIsDialledAgain() {
    let phone = Phone.live()
    phone.log.removeAll()
    phone.sound(frames: 4)
    phone.clock.advance(31_000)
    XCTAssertTrue(phone.log.contains("send ping"))
    XCTAssertEqual(phone.call.status.state, .reconnecting)
    XCTAssertEqual(phone.hub.dials, 2)
  }

  func testALinkLostBeforeTheFirstSoundIsDialledAgainAndTheMicrophoneStillWorks() {
    let phone = Phone()
    phone.ring()
    phone.call.answer()
    phone.call.systemActivated()
    phone.carrier.drop()
    XCTAssertEqual(phone.call.status.state, .connecting)
    phone.clock.advance(1000)
    XCTAssertEqual(phone.hub.dials, 2)
    phone.greet()
    phone.hubOpens()
    phone.config()
    phone.sound(frames: 4)
    XCTAssertEqual(phone.call.status.state, .live)
    phone.talk()
    XCTAssertFalse(phone.call.status.isMuted)
    XCTAssertTrue(phone.audio.hasTap)
  }

  func testAnAnswerThatComesBeforeTheWayToTheHub() {
    let phone = Phone()
    phone.call.answer()
    phone.call.systemActivated()
    phone.call.prepare(camera: 42, hub: phone.hub.access)
    phone.greet()
    XCTAssertTrue(phone.log.contains("send open"))
    phone.hubOpens()
    phone.config()
    phone.sound(frames: 4)
    XCTAssertEqual(phone.call.status.state, .live)
  }

  func testALinkLostWhileItRingsIsDialledAgainByTheAnswer() {
    let phone = Phone()
    phone.ring()
    phone.carrier.drop()
    XCTAssertEqual(phone.call.status.state, .preparing)
    phone.clock.advance(20_000)
    XCTAssertEqual(phone.hub.dials, 1)
    phone.call.answer()
    XCTAssertEqual(phone.hub.dials, 2)
    XCTAssertEqual(phone.call.status.state, .connecting)
  }

  func testAnHttpAddressGoesOverTheChannelAndNothingElseIsDialled() {
    let phone = Phone(address: "http://hub.test")
    phone.call.prepare(camera: 42, hub: phone.hub.access)
    XCTAssertEqual(phone.hub.kinds, ["channel"])
    let secure = Phone()
    secure.call.prepare(camera: 42, hub: secure.hub.access)
    secure.clock.settle()
    XCTAssertEqual(secure.hub.kinds, ["socket"])
    let neither = Phone(address: "ws://hub.test")
    neither.call.prepare(camera: 42, hub: neither.hub.access)
    XCTAssertEqual(neither.hub.kinds, [])
    XCTAssertEqual(neither.call.status.state, .ended(.failed))
  }

  // MARK: 5. Interruptions

  func testAnInterruptionStopsTheEngineAndTheLineStays() {
    for isMuted in [false, true] {
      let phone = Phone.live()
      phone.talk()
      phone.call.setMuted(isMuted)
      phone.call.systemDeactivated()
      XCTAssertEqual(phone.audio.stops, 1)
      XCTAssertFalse(phone.audio.hasTap)
      let played = phone.audio.played.count
      phone.sound(frames: 5)
      XCTAssertEqual(phone.audio.played.count, played)
      XCTAssertFalse(phone.carrier.isClosed)
      phone.call.systemActivated()
      XCTAssertEqual(phone.audio.starts, 2)
      XCTAssertEqual(phone.call.status.isMuted, isMuted)
      XCTAssertTrue(phone.audio.hasTap)
      phone.sound(frames: 5)
      XCTAssertGreaterThan(phone.audio.played.count, played)
      XCTAssertEqual(phone.hub.dials, 1)
      phone.speak()
      XCTAssertEqual(phone.voices.last?.first, isMuted ? MuLaw.silence : MuLaw.encode(9000))
    }
  }

  func testATalkThatEndedForSilenceInAnInterruptionIsAskedAgain() {
    let phone = Phone.live()
    phone.talk()
    phone.call.systemDeactivated()
    phone.hubSays(#"{"t":"talk.ended","stream":1,"reason":"silence"}"#)
    XCTAssertFalse(phone.call.status.isMuted)
    phone.log.removeAll()
    phone.call.systemActivated()
    XCTAssertTrue(phone.log.contains("ask talk"))
  }

  // MARK: 6. A change of route or of hardware

  func testChangesInABurstRebuildTheEngineOnce() {
    let phone = Phone.live()
    phone.talk()
    phone.call.setMuted(true)
    for _ in 0..<3 {
      phone.audio.events?(.changed)
      phone.clock.advance(100)
    }
    XCTAssertEqual(phone.audio.starts, 1)
    phone.clock.advance(1000)
    XCTAssertEqual(phone.audio.starts, 2)
    XCTAssertEqual(phone.audio.stops, 1)
    XCTAssertTrue(phone.audio.hasTap)
    XCTAssertTrue(phone.call.status.isMuted)
    XCTAssertEqual(phone.hub.dials, 1)
    XCTAssertEqual(phone.call.status.state, .live)
  }

  func testTheRouteIsHandedToTheAudio() {
    let phone = Phone.live()
    phone.call.setRoute(.speaker)
    XCTAssertEqual(phone.call.status.route, .speaker)
    XCTAssertTrue(phone.log.contains("route speaker"))
  }

  // MARK: 7. A talk the hub refuses

  func testARefusedTalkIsSaidOnceAndAskedAgainByTheNextUnmute() {
    for (status, reason, refusal) in [(409, "busy", TalkRefusal.busy), (403, "scope", .noRight)] {
      let phone = Phone.live()
      phone.call.setMuted(false)
      phone.hub.answerTalk(.refused(status: status, reason: reason))
      XCTAssertEqual(phone.refusals, [refusal])
      XCTAssertTrue(phone.call.status.isMuted)
      let played = phone.audio.played.count
      phone.sound(frames: 5)
      phone.clock.advance(3000)
      XCTAssertGreaterThan(phone.audio.played.count, played)
      XCTAssertEqual(phone.refusals, [refusal])
      XCTAssertEqual(phone.call.status.state, .live)
      phone.log.removeAll()
      phone.call.setMuted(false)
      XCTAssertTrue(phone.log.contains("ask talk"))
    }
  }

  func testAPersonWhoMayNotTalkIsToldAndNoMicrophoneIsOpened() {
    for isEarly in [false, true] {
      let phone = Phone()
      phone.ring()
      if isEarly { phone.call.setMuted(false) }
      phone.call.answer()
      phone.call.systemActivated()
      phone.hubOpens(canTalk: false)
      if !isEarly { phone.call.setMuted(false) }
      XCTAssertEqual(phone.refusals, [.noRight], "\(isEarly)")
      XCTAssertTrue(phone.call.status.isMuted)
      XCTAssertFalse(phone.audio.hasTap)
    }
  }

  // MARK: 8. A new config

  func testANewSoundConfigInTheMiddleOfTheCall() {
    let phone = Phone.live()
    phone.config(rate: 16_000, epoch: 2)
    phone.log.removeAll()
    phone.sound(frames: 5, epoch: 2)
    XCTAssertEqual(phone.audio.rates, [32_000, 16_000])
    XCTAssertGreaterThan(phone.log.filter { $0 == "play 2" }.count, 2)
    XCTAssertEqual(phone.call.status.state, .live)
  }

  // MARK: 9. The longest call

  func testTenMinutesEndTheCall() {
    let phone = Phone.live()
    phone.carrier.pongs = true
    phone.clock.advance(599_000 - phone.clock.now)
    XCTAssertEqual(phone.call.status.state, .live)
    phone.clock.advance(2000)
    XCTAssertEqual(phone.call.status.state, .ended(.tooLong))
    XCTAssertEqual(phone.audio.stops, 1)
  }

  // MARK: 10. A clock that jumps

  func testSoundThatWaitedWhileThePhoneSleptIsNotPlayed() {
    let phone = Phone.live()
    let played = phone.audio.played.count
    phone.send(frames: 3)
    XCTAssertEqual(phone.audio.played.count, played)
    phone.clock.jump(8000)
    phone.call.setMuted(true)
    XCTAssertEqual(phone.audio.played.count, played)
    XCTAssertEqual(phone.call.status.state, .live)
    phone.sound(frames: 4)
    XCTAssertGreaterThan(phone.audio.played.count, played)
  }

  func testAJumpPastTheTenMinutesEndsTheCallAtTheNextWord() {
    let phone = Phone.live()
    phone.clock.jump(3_600_000)
    phone.sound(frames: 1)
    XCTAssertEqual(phone.call.status.state, .ended(.tooLong))
  }

  func testAJumpBeforeTheActivationDoesNotPlayLate() {
    let phone = Phone()
    phone.ring()
    phone.call.answer()
    phone.clock.jump(5000)
    phone.call.systemActivated()
    XCTAssertEqual(phone.call.status.state, .ended(.audioUnavailable))
    XCTAssertEqual(phone.audio.starts, 0)
  }

  // MARK: Secrets

  func testNoSecretIsInAnythingTheCallSays() {
    let phone = Phone.live()
    phone.talk()
    var printed = ""
    dump(phone.call, to: &printed)
    dump(phone.call.status, to: &printed)
    dump(phone.hub.access, to: &printed)
    printed += "\(phone.call) \(phone.news)"
    XCTAssertFalse(printed.contains("s3cr3t"), printed)
  }
}
