import XCTest

import LiveCallCore

@testable import LiveCallOwner

/// The microphone and the mute button, and the ways a call that is on can lose its audio.
final class LiveCallPrivacyTests: XCTestCase {
  private static let secret = MuLaw.encode(9000)
  private static let spoken = MuLaw.encode(1000)

  // MARK: What was spoken while muted

  func testWordsSpokenWhileMutedAreNotSentAfterTheUnmute() {
    let phone = Phone.live()
    phone.talk()
    phone.clock.advance(500)
    // Half a frame is left waiting in the framer.
    phone.hear(ms: 20, endedAgoMs: 0)
    phone.call.setMuted(true)
    phone.clock.advance(200)
    phone.call.setMuted(false)
    phone.clock.advance(50)
    // 50 ms spoken while muted and 50 ms after the unmute, in one piece.
    let piece = [Int16](repeating: 9000, count: 400) + [Int16](repeating: 1000, count: 400)
    phone.audio.events?(.microphone(piece, ageMs: 100))
    phone.clock.advance(100)
    phone.hear(ms: 100, endedAgoMs: 0, level: 1000)
    let sent = phone.voices.flatMap { $0 }
    XCTAssertFalse(sent.contains(Self.secret))
    XCTAssertTrue(sent.contains(Self.spoken))
  }

  func testNothingSpokenBeforeTheFirstUnmuteIsSent() {
    let phone = Phone.live()
    phone.clock.advance(500)
    phone.talk()
    phone.hear(ms: 100, endedAgoMs: 40)
    XCTAssertEqual(phone.voices, [])
    phone.clock.advance(200)
    phone.hear(ms: 40, endedAgoMs: 0)
    XCTAssertEqual(phone.voices.last?.first, Self.secret)
  }

  func testNothingSpokenBeforeTheUnmuteAfterAReconnectionIsSent() {
    let phone = Phone.live()
    phone.talk()
    phone.carrier.drop()
    phone.clock.advance(1000)
    phone.greet()
    phone.hubOpens()
    phone.config()
    phone.sound(frames: 4)
    phone.talk()
    phone.hear(ms: 100, endedAgoMs: 40)
    XCTAssertEqual(phone.voices, [])
  }

  func testAfterTheMuteOnlySilenceGoesAlsoFromAPieceThatBeganBefore() {
    let phone = Phone.live()
    phone.talk()
    phone.clock.advance(500)
    phone.call.setMuted(true)
    phone.clock.advance(50)
    phone.hear(ms: 100, endedAgoMs: 0)
    XCTAssertFalse(phone.voices.isEmpty)
    XCTAssertTrue(phone.voices.flatMap { $0 }.allSatisfy { $0 == MuLaw.silence })
  }

  func testAFrameIsAsOldAsItsCaptureAndNotAsItsArrival() {
    let phone = Phone.live()
    phone.talk()
    phone.clock.advance(1000)
    // Later than the hub plays anything.
    phone.hear(ms: 40, endedAgoMs: 400)
    XCTAssertEqual(phone.voices, [])
  }

  // MARK: The wish to talk

  func testAnUnmuteWhileARebuildIsPendingIsAppliedAfterIt() {
    let phone = Phone.live()
    phone.audio.events?(.changed)
    // The engine is stopped: nothing can be opened on it.
    phone.audio.microphone = .failed
    phone.call.setMuted(false)
    XCTAssertFalse(phone.call.status.isMuted)
    phone.audio.microphone = .open
    phone.clock.advance(300)
    XCTAssertTrue(phone.audio.hasTap)
    XCTAssertFalse(phone.call.status.isMuted)
    XCTAssertTrue(phone.log.contains("ask talk"))
  }

  func testAnUnmuteWhileTheLinkIsLostIsAnsweredWithAStatus() {
    let phone = Phone.live()
    phone.carrier.drop()
    let before = phone.statuses.count
    phone.call.setMuted(false)
    XCTAssertEqual(phone.statuses.count, before + 1)
    XCTAssertEqual(phone.statuses.last?.isMuted, true)
    XCTAssertEqual(phone.statuses.last?.state, .reconnecting)
  }

  func testEveryMicrophoneThatDoesNotOpenIsAnsweredWithAStatus() {
    for result in [MicrophoneStart.failed, .denied] {
      let phone = Phone.live()
      phone.audio.microphone = result
      for _ in 0..<2 {
        let before = phone.statuses.count
        phone.call.setMuted(false)
        XCTAssertGreaterThan(phone.statuses.count, before, "\(result)")
        XCTAssertEqual(phone.statuses.last?.isMuted, true, "\(result)")
      }
    }
  }

  func testAnUnmuteWithoutTheRightIsAnsweredWithAStatus() {
    let phone = Phone()
    phone.ring()
    phone.call.answer()
    phone.call.systemActivated()
    phone.hubOpens(canTalk: false)
    let before = phone.statuses.count
    phone.call.setMuted(false)
    XCTAssertEqual(phone.statuses.count, before + 1)
    XCTAssertEqual(phone.statuses.last?.isMuted, true)
  }

  func testAMicrophoneThatDoesNotOpenAgainMutesTheLineToo() {
    let phone = Phone()
    phone.ring()
    phone.call.answer()
    phone.call.systemActivated()
    // Before the hub opened the stream: the line waits to ask for the talk.
    phone.call.setMuted(false)
    phone.audio.events?(.changed)
    phone.audio.microphone = .failed
    phone.clock.advance(300)
    XCTAssertTrue(phone.call.status.isMuted)
    phone.hubOpens()
    XCTAssertFalse(phone.log.contains("ask talk"))
  }

  func testAChangeSaidByTheOpenItselfKeepsTheWishAndIsBounded() {
    for isHealed in [true, false] {
      let phone = Phone.live()
      phone.carrier.pongs = true
      phone.audio.microphone = .failed
      phone.audio.beforeOpened = { [unowned phone] in phone.audio.events?(.changed) }
      phone.call.setMuted(false)
      XCTAssertFalse(phone.call.status.isMuted)
      if isHealed {
        phone.audio.beforeOpened = nil
        phone.audio.microphone = .open
      }
      phone.sound(frames: 4)
      phone.clock.advance(10_000)
      XCTAssertEqual(phone.call.status.isMuted, !isHealed)
      XCTAssertEqual(phone.audio.hasTap, isHealed)
      XCTAssertEqual(phone.call.status.state, .live)
      XCTAssertLessThan(phone.audio.starts, 15)
    }
  }

  // MARK: A rebuild that fails

  func testARebuildThatFailsIsTriedAgain() {
    let phone = Phone.live()
    phone.audio.events?(.changed)
    phone.audio.isStartable = false
    phone.clock.advance(1800)
    XCTAssertEqual(phone.call.status.state, .live)
    phone.audio.isStartable = true
    phone.clock.advance(300)
    XCTAssertEqual(phone.audio.starts, 2)
    XCTAssertEqual(phone.call.status.state, .live)
    let played = phone.audio.played.count
    phone.sound(frames: 4)
    XCTAssertGreaterThan(phone.audio.played.count, played)
  }

  func testARebuildThatKeepsFailingEndsTheCallAfterThreeSeconds() {
    let phone = Phone.live()
    phone.carrier.pongs = true
    phone.audio.events?(.changed)
    phone.audio.isStartable = false
    phone.clock.advance(3299)
    XCTAssertEqual(phone.call.status.state, .live)
    phone.clock.advance(1)
    XCTAssertEqual(phone.call.status.state, .ended(.audioUnavailable))
    XCTAssertEqual(phone.audio.attempts, 12)
  }

  func testAnEndOrADeactivationStopsTheRetries() {
    for isEnd in [true, false] {
      let phone = Phone.live()
      phone.carrier.pongs = true
      phone.audio.events?(.changed)
      phone.audio.isStartable = false
      phone.clock.advance(700)
      let attempts = phone.audio.attempts
      XCTAssertGreaterThan(attempts, 2)
      isEnd ? phone.call.end(.hungUp) : phone.call.systemDeactivated()
      phone.clock.advance(10_000)
      XCTAssertEqual(phone.audio.attempts, attempts, "\(isEnd)")
    }
  }

  // MARK: Sound that is not taken

  func testFramesTheAudioDoesNotTakeAreNotALiveCall() {
    let phone = Phone()
    phone.audio.isPlayable = false
    phone.answerAndHear()
    XCTAssertEqual(phone.call.status.state, .connecting)
    phone.clock.advance(3000)
    XCTAssertEqual(phone.call.status.state, .ended(.failed))
  }

  // MARK: An audio that is not given back

  func testADeactivationWithoutAnActivationEndsTheCallAfterAMinute() {
    let phone = Phone.live()
    phone.carrier.pongs = true
    phone.call.systemDeactivated()
    phone.clock.advance(30_000)
    phone.call.systemDeactivated()
    phone.clock.advance(29_999)
    XCTAssertEqual(phone.call.status.state, .live)
    phone.clock.advance(1)
    XCTAssertEqual(phone.call.status.state, .ended(.interrupted))
  }

  func testAnActivationInTimeKeepsTheCall() {
    let phone = Phone.live()
    phone.carrier.pongs = true
    phone.call.systemDeactivated()
    phone.clock.advance(59_000)
    phone.call.systemActivated()
    phone.clock.advance(10_000)
    XCTAssertEqual(phone.call.status.state, .live)
  }

  // MARK: A call that is dropped

  func testACallDroppedWithoutAnEndStopsItsAudioAndClosesItsCarrier() {
    let log = Log()
    let clock = FakeClock()
    let audio = FakeAudio(log: log)
    let hub = FakeHub(log: log, address: URL(string: "https://hub.test")!, clock: clock)
    var call: LiveCall? = LiveCall(clock: clock, audio: audio, carriers: hub.makers) { _ in }
    call?.prepare(camera: 42, hub: hub.access)
    clock.settle()
    call?.answer()
    call?.systemActivated()
    weak let released = call
    call = nil
    clock.settle()
    XCTAssertNil(released)
    XCTAssertEqual(audio.stops, 1)
    XCTAssertTrue(hub.carriers.allSatisfy(\.isClosed))
  }

  // MARK: The carrier of before

  func testWhatTheOldCarrierSaysAfterARedialIsIgnored() {
    let phone = Phone.live()
    let old = phone.carrier
    old.drop()
    phone.clock.advance(1000)
    phone.greet()
    phone.hubOpens()
    phone.config()
    phone.sound(frames: 4)
    old.emit(.text(#"{"t":"bye","reason":"access-changed"}"#))
    old.emit(.ended(.failed))
    phone.clock.settle()
    XCTAssertEqual(phone.call.status.state, .live)
    XCTAssertEqual(phone.hub.dials, 2)
  }
}
