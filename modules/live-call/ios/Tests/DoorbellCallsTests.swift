import Foundation
import XCTest

import LiveCallCarriers
import LiveCallCore

@testable import LiveCallOwner

/// The one owner of the doorbell calls of an iPhone on the hub's live protocol.
final class DoorbellCallsTests: XCTestCase {
  private let other = DoorbellRing(uuid: UUID(), callId: "cid-2", camera: 42, hubKey: "slot")
  private let elsewhere = DoorbellRing(uuid: UUID(), callId: "cid-3", camera: 7, hubKey: "slot")

  func testACallAnsweredOnAnIPhoneIsHeardAndTalksBothWays() {
    let desk = Desk()
    desk.ringing()
    XCTAssertEqual(desk.asked, ["get cid-1"])
    XCTAssertFalse(desk.log.contains("send open"))
    desk.answer()
    XCTAssertEqual(desk.asked, ["get cid-1", "answered cid-1"])
    XCTAssertEqual(desk.log.filter { ["category", "fulfil", "system mute true"].contains($0) }, ["category", "fulfil", "system mute true"])
    XCTAssertEqual(desk.audios[0].starts, 0)
    desk.activate()
    desk.hear()
    XCTAssertFalse(desk.audios[0].played.isEmpty)
    desk.unmuteAndTalk()
    desk.speak()
    XCTAssertEqual(desk.carriers[0].voices.count, 1)
    desk.end(.hungUp)
    XCTAssertEqual(desk.hangUps, 1)
    XCTAssertFalse(desk.audios[0].hasTap)
    XCTAssertEqual(desk.states.last?.end, "hung-up")
    XCTAssertFalse(desk.log.contains { $0.hasPrefix("system end") }, "the system asked for it")
  }

  // MARK: 1. The activation and the line, in either order

  func testTheActivationBeforeTheLineIsReadyPlaysAndRecordsNothingEarly() {
    let desk = Desk()
    desk.ring()
    desk.answer()
    XCTAssertTrue(desk.activate())
    XCTAssertFalse(desk.log.contains("fulfil"))
    XCTAssertFalse(desk.audios[0].hasTap)
    XCTAssertTrue(desk.audios[0].played.isEmpty)
    desk.reply()
    desk.greet()
    XCTAssertEqual(desk.count("fulfil"), 1)
    desk.hear()
    XCTAssertFalse(desk.audios[0].played.isEmpty)
    XCTAssertFalse(desk.audios[0].hasTap)
  }

  func testTheLineReadyBeforeTheActivationPlaysAndRecordsNothingEarly() {
    let desk = Desk()
    desk.ringing()
    XCTAssertFalse(desk.activate(), "nothing was answered")
    desk.answer()
    desk.hear()
    desk.mute(false)
    XCTAssertEqual(desk.audios[0].starts, 0)
    XCTAssertTrue(desk.audios[0].played.isEmpty)
    XCTAssertFalse(desk.audios[0].hasTap)
    desk.activate()
    desk.hear()
    XCTAssertFalse(desk.audios[0].played.isEmpty)
    XCTAssertTrue(desk.audios[0].hasTap)
  }

  // MARK: 2. The system or the hub that says nothing

  func testAnActivationThatNeverComesEndsTheCallAsFailed() {
    let desk = Desk()
    desk.ringing()
    desk.answer()
    desk.clock.advance(1999)
    XCTAssertFalse(desk.log.contains("system end failed"))
    desk.clock.advance(1)
    XCTAssertEqual(desk.count("system end failed"), 1)
    XCTAssertEqual(desk.count("fulfil"), 1)
    XCTAssertEqual(desk.count("fail"), 0)
    XCTAssertTrue(desk.lines.contains("42 call: ended, no-audio"))
    XCTAssertEqual(desk.hangUps, 1)
  }

  func testAnAnswerWithoutAPassIsFailedOnceWithinEightSeconds() {
    let desk = Desk()
    desk.ring()
    desk.answer()
    desk.clock.advance(7999)
    XCTAssertEqual(desk.count("fail") + desk.count("fulfil"), 0)
    desk.clock.advance(1)
    XCTAssertEqual(desk.count("fail"), 1)
    XCTAssertEqual(desk.count("system end failed"), 1)
    desk.clock.advance(20_000)
    desk.end(.hungUp)
    XCTAssertEqual(desk.count("fail") + desk.count("fulfil"), 1)
    XCTAssertEqual(desk.hangUps, 1)
  }

  func testALineThatComesLateStillHasItsTimeForTheActivation() {
    let desk = Desk()
    desk.ring()
    desk.answer()
    desk.clock.advance(2500)
    desk.reply()
    desk.greet()
    XCTAssertEqual(desk.count("fulfil"), 1)
    desk.clock.advance(1500)
    XCTAssertFalse(desk.log.contains("system end failed"), "the system activates after the answer is fulfilled")
    desk.activate()
    XCTAssertEqual(desk.audios[0].starts, 1)
  }

  // MARK: 3. Over while something is still on its way

  func testHungUpOrCancelledWhileThePassIsOnItsWayOpensNothing() {
    for how in [RingEnd.hungUp, .cancelled] {
      let desk = Desk()
      desk.ring()
      if how == .hungUp { desk.answer() }
      desk.end(how)
      for question in desk.questions where question.verb != .hangUp { desk.reply(question.verb) }
      desk.activate()
      desk.clock.advance(20_000)
      XCTAssertEqual(desk.carriers.count, 0, "\(how)")
      XCTAssertEqual(desk.requests.count, 0, "\(how)")
      XCTAssertEqual(desk.hangUps, 1, "\(how)")
      XCTAssertEqual(desk.audios[0].opens, 0, "\(how)")
      XCTAssertEqual(desk.audios[0].starts, 0, "\(how)")
      XCTAssertEqual(desk.count("fail"), how == .hungUp ? 1 : 0, "\(how)")
    }
  }

  func testOverWhileTheTicketIsOnItsWayOpensNothing() {
    let desk = Desk()
    desk.isHolding = true
    desk.ring()
    desk.reply()
    XCTAssertEqual(desk.requests.count, 1)
    desk.end(.cancelled)
    desk.release()
    XCTAssertEqual(desk.carriers.count, 0)
    XCTAssertEqual(desk.hangUps, 1)
  }

  func testOverWhileTheConnectionIsOnItsWayOpensNothing() {
    let desk = Desk()
    desk.ring()
    desk.reply()
    desk.answer()
    desk.end(.hungUp)
    desk.greet()
    XCTAssertTrue(desk.carriers[0].isClosed)
    XCTAssertFalse(desk.log.contains("send open"))
    XCTAssertEqual(desk.hangUps, 1)
    XCTAssertEqual(desk.audios[0].opens, 0)
  }

  func testOverBeforeTheOfferIsGivenAsksTheHubNothingMore() {
    let desk = Desk()
    desk.ring(DoorbellRing(uuid: Desk.first.uuid, callId: "cid-1", camera: 42, hubKey: nil))
    desk.calls.handPass(callId: "cid-1", address: "http://hub.local", token: Secret("tok"), camera: 42, livesMs: 600_000)
    desk.clock.settle()
    XCTAssertEqual(desk.offers.count, 1)
    desk.end(.cancelled)
    desk.offers[0](Secret("offer"))
    desk.clock.settle()
    XCTAssertEqual(desk.requests.count, 0)
  }

  func testARingThatRanOutOrWasAnsweredElsewhereIsNotHungUpByThisPhone() {
    for how in [RingEnd.unanswered, .answeredElsewhere] {
      let desk = Desk()
      desk.ringing()
      desk.end(how)
      XCTAssertEqual(desk.hangUps, 0, "\(how)")
      XCTAssertTrue(desk.carriers[0].isClosed, "\(how)")
    }
  }

  // MARK: 4. Whose audio session it is

  func testOfTwoRingsTheActivationGoesToTheOneThatWasAnswered() {
    for second in [other, elsewhere] {
      let desk = Desk()
      desk.ringing()
      desk.ring(second)
      desk.reply(body: Desk.pass(camera: second.camera), callId: second.callId)
      desk.greet(1)
      desk.answer()
      desk.activate()
      XCTAssertEqual(desk.audios.map(\.starts), [1, 0], "\(second.camera)")
      desk.answer(second)
      XCTAssertEqual(desk.audios[0].stops, 1, "the first gives the audio up")
      desk.end(.hungUp)
      desk.deactivate()
      desk.activate()
      XCTAssertEqual(desk.audios.map(\.starts), [1, 1], "\(second.camera)")
    }
  }

  func testAnAnsweredWalkieCallTakesTheActivationFromARingingDoorbell() {
    let desk = Desk()
    desk.ringing()
    let walkie = UUID()
    desk.calls.walkieAnswered(walkie)
    XCTAssertFalse(desk.activate())
    XCTAssertEqual(desk.audios[0].starts, 0)
    XCTAssertFalse(desk.calls.holdsAudio)
  }

  func testADoorbellAnsweredWhileAWalkieCallHoldsTheSessionTakesTheActivation() {
    let desk = Desk()
    desk.ringing()
    let walkie = UUID()
    desk.calls.walkieAnswered(walkie)
    desk.answer()
    XCTAssertTrue(desk.activate())
    XCTAssertEqual(desk.audios[0].starts, 1)
    XCTAssertTrue(desk.calls.holdsAudio)
  }

  func testAWalkieCallAnsweredDuringADoorbellCallTakesTheActivationAndGivesItBack() {
    let desk = Desk()
    desk.live()
    let walkie = UUID()
    desk.calls.walkieAnswered(walkie)
    desk.clock.settle()
    XCTAssertEqual(desk.audios[0].stops, 1, "the engine of the doorbell stops")
    XCTAssertFalse(desk.activate(), "the walkie listens")
    XCTAssertEqual(desk.audios[0].starts, 1)
    desk.calls.walkieEnded(walkie)
    XCTAssertTrue(desk.activate())
    XCTAssertEqual(desk.audios[0].starts, 2)
  }

  // MARK: 5. The system forgets everything

  func testAResetStopsEverythingAndTheNextRingWorks() {
    let desk = Desk()
    desk.live()
    desk.unmuteAndTalk()
    desk.calls.reset()
    desk.clock.settle()
    XCTAssertEqual(desk.audios[0].stops, 1)
    XCTAssertTrue(desk.carriers[0].isClosed)
    XCTAssertEqual(desk.hangUps, 1)
    XCTAssertFalse(desk.activate())
    XCTAssertFalse(desk.calls.holdsAudio)
    desk.ringing(other)
    desk.answer(other)
    XCTAssertTrue(desk.activate())
    XCTAssertEqual(desk.audios[1].starts, 1)
    XCTAssertEqual(desk.count("fulfil"), 2)
  }

  // MARK: 6. A cold start

  func testTheCallIsReportedBeforeAnythingElseIsDone() {
    let desk = Desk()
    desk.calls.ring(Desk.first) { desk.log.append("report") }
    XCTAssertEqual(desk.log, ["report"], "nothing is asked until the report has returned and the queue runs")
    XCTAssertEqual(desk.audios.count, 0)
    desk.clock.settle()
    XCTAssertEqual(desk.log, ["report", "pass get"], "and then with no help from JavaScript")
  }

  func testEveryRingIsReportedWhateverTheProtocolAndAlsoTwice() {
    let desk = Desk()
    desk.isChosen = false
    desk.ring()
    desk.ring()
    desk.isChosen = true
    desk.ring(other)
    desk.ring(other)
    XCTAssertEqual(desk.count("report"), 4)
    XCTAssertEqual(desk.asked, ["get cid-2"])
  }

  // MARK: 7. The protocol is the one of the ring

  func testAChangeOfTheSettingDuringACallChangesNothingOfIt() {
    let desk = Desk()
    desk.ringing()
    desk.isChosen = false
    desk.ring()
    XCTAssertTrue(desk.calls.isNative(Desk.first.uuid))
    desk.answer()
    XCTAssertTrue(desk.activate())
    XCTAssertEqual(desk.audios[0].starts, 1)

    let old = Desk()
    old.isChosen = false
    old.ring()
    old.isChosen = true
    old.ring()
    XCTAssertFalse(old.calls.isNative(Desk.first.uuid))
    XCTAssertEqual(old.asked, [])
    XCTAssertEqual(old.audios.count, 0)
  }

  // MARK: 8. The mute button

  func testMutedAndUnmutedFromTheLockScreenAsFromTheApp() {
    let desk = Desk()
    desk.ringing()
    desk.mute(false)
    desk.answer()
    desk.activate()
    desk.hear()
    XCTAssertEqual(desk.states.last?.status.isMuted, true, "an unmute before the answer is not one")
    XCTAssertEqual(desk.count("system mute true"), 1, "the system's button follows the call")
    desk.mute(true)
    XCTAssertEqual(desk.audios[0].opens, 0)
    XCTAssertFalse(desk.log.contains("ask talk"))
    desk.unmuteAndTalk()
    XCTAssertEqual(desk.audios[0].opens, 1)
    XCTAssertEqual(desk.requests.filter { $0.url?.path.hasSuffix("talk/42/session") == true }.count, 1)
    XCTAssertEqual(desk.states.last?.status.isMuted, false)
    XCTAssertEqual(desk.count("system mute true"), 1, "nothing is asked back of the system's own unmute")
    desk.mute(true)
    desk.speak()
    XCTAssertEqual(desk.carriers[0].voices.last?.first, MuLaw.silence)
  }

  func testWithoutTheMicrophonePermissionTheCallListensAndSaysSo() {
    let desk = Desk()
    desk.live()
    desk.audios[0].microphone = .denied
    desk.mute(false)
    XCTAssertEqual(desk.states.last?.status.isMicrophoneDenied, true)
    XCTAssertEqual(desk.states.last?.status.state, .live)
    XCTAssertEqual(desk.count("system mute true"), 2, "the button goes back to muted")
    XCTAssertFalse(desk.log.contains("ask talk"))
  }

  // MARK: 9. The session taken and given back

  func testTheSoundGoesOnAfterADeactivationWithTheMicrophoneAsItWasLeft() {
    for isMuted in [true, false] {
      let desk = Desk()
      desk.live()
      desk.unmuteAndTalk()
      desk.mute(isMuted)
      desk.deactivate()
      XCTAssertFalse(desk.audios[0].hasTap)
      XCTAssertTrue(desk.activate())
      XCTAssertEqual(desk.audios[0].starts, 2)
      desk.hear()
      desk.speak()
      XCTAssertEqual(desk.carriers[0].voices.last?.first == MuLaw.silence, isMuted)
      XCTAssertGreaterThan(desk.audios[0].played.count, 4)
    }
  }

  // MARK: 10. JavaScript serves the same call

  func testTheHubHearsAnsweredOnceAlsoWhenJavaScriptServesTheCallToo() {
    let desk = Desk()
    desk.ringing()
    desk.answer()
    desk.answer()
    desk.calls.handPass(callId: "cid-1", address: "https://hub.test", token: Secret("t"), camera: 42, livesMs: 600_000)
    desk.clock.settle()
    desk.reply(.answered)
    XCTAssertEqual(desk.asked.filter { $0.hasPrefix("answered") }.count, 1)
    XCTAssertEqual(desk.carriers.count, 1, "one line")
    XCTAssertEqual(desk.count("fulfil"), 1)
    XCTAssertEqual(desk.count("fail"), 1, "the second answer is failed, once")
  }

  func testWithoutTheHubProtocolNothingIsAskedOfAnybody() {
    let desk = Desk()
    desk.isChosen = false
    desk.ring()
    XCTAssertFalse(desk.calls.isNative(Desk.first.uuid))
    desk.calls.handPass(callId: "cid-1", address: "https://hub.test", token: Secret("t"), camera: 42, livesMs: 600_000)
    XCTAssertFalse(desk.activate())
    desk.end(.hungUp)
    XCTAssertEqual(desk.asked, [])
    XCTAssertEqual(desk.carriers.count, 0)
    XCTAssertEqual(desk.audios.count, 0)
  }

  // MARK: The hand-over of a pass

  func testAHandedPassServesACallWhosePhoneCouldNotAsk() {
    let desk = Desk()
    desk.ring(DoorbellRing(uuid: Desk.first.uuid, callId: "cid-1", camera: 42, hubKey: nil))
    XCTAssertEqual(desk.asked, [])
    desk.calls.handPass(callId: "cid-1", address: "https://hub.test", token: Secret("t"), camera: 7, livesMs: 600_000)
    desk.clock.settle()
    XCTAssertEqual(desk.carriers.count, 0, "a pass for another camera")
    desk.calls.handPass(callId: "cid-1", address: "https://hub.test", token: Secret("t"), camera: 42, livesMs: 600_000)
    desk.clock.settle()
    desk.greet()
    desk.answer()
    XCTAssertEqual(desk.count("fulfil"), 1)
    desk.end(.hungUp)
    XCTAssertEqual(desk.hangUps, 0, "no credential to tell it with")
  }

  // MARK: The hub's refusals

  func testTheHubsRefusalOfThePassAfterTheAnswer() {
    let cases: [(Int, String, String, String)] = [
      (404, "unknown", "unknown", "system end remoteEnded"), (403, "no-access", "no-access", "system end failed"),
    ]
    for (status, reason, word, told) in cases {
      let desk = Desk()
      desk.ring()
      desk.reply(status: status, body: Data(#"{"reason":"\#(reason)"}"#.utf8))
      XCTAssertEqual(desk.count(told), 0, "it keeps ringing")
      desk.answer()
      desk.reply(.answered, status: status, body: Data(#"{"reason":"\#(reason)"}"#.utf8))
      XCTAssertEqual(desk.count("fail"), 1, reason)
      XCTAssertEqual(desk.count(told), 1, reason)
      XCTAssertEqual(desk.states.last?.end, word)
    }
  }

  func testAPassThatFailedDuringTheRingIsTakenFromTheAnswer() {
    let desk = Desk()
    desk.ring()
    desk.reply(status: nil, body: Data())
    desk.answer()
    desk.reply(.answered)
    desk.greet()
    XCTAssertEqual(desk.count("fulfil"), 1)
  }

  func testAHubWithoutSoundOnlyEndsTheAnsweredCallAsTooOldAndOffersNoMedia() {
    let desk = Desk()
    desk.ring()
    desk.reply()
    desk.greet(features: #""sound","talk""#)
    XCTAssertFalse(desk.log.contains { $0.hasPrefix("system end") }, "the doorbell keeps ringing")
    XCTAssertEqual(desk.states.last?.end, "hub-too-old")
    desk.answer()
    XCTAssertEqual(desk.count("fail"), 1)
    XCTAssertEqual(desk.count("system end failed"), 1)
    XCTAssertFalse(desk.log.contains("send open"))
    XCTAssertEqual(desk.offers.count, 0)
  }

  // MARK: 11. No secret anywhere

  func testNoSecretIsInAnAddressALogOrWhatTheCallSays() {
    let desk = Desk()
    desk.live()
    desk.unmuteAndTalk()
    desk.clock.advance(16_000)
    desk.calls.handPass(callId: "cid-1", address: "https://hub.test", token: Secret("tok-s3cr3t"), camera: 42, livesMs: 600_000)
    var said = desk.log + desk.lines + desk.requests.map { $0.url!.absoluteString }
    said += desk.states.map { String(reflecting: $0) }
    said.append(String(reflecting: desk.calls!))
    let pass = CallPass(address: URL(string: "https://hub.test")!, camera: 42, token: Secret("tok-s3cr3t"))
    said += [String(describing: pass), String(reflecting: PassOutcome.pass(pass))]
    dump(desk.calls!, to: &said[said.count - 1])
    desk.end(.hungUp)
    XCTAssertEqual(said.filter { $0.contains("s3cr3t") }, [])
    XCTAssertTrue(desk.requests.contains { $0.value(forHTTPHeaderField: "Authorization") == "Bearer tok-s3cr3t" })
    XCTAssertTrue(desk.requests.contains { $0.value(forHTTPHeaderField: "x-dominevo-talk-session") == "sid-s3cr3t" })
  }
}
