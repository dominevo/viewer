import XCTest

import LiveCallCarriers
import LiveCallCore

@testable import LiveCallOwner

/// A call is on once its line is open: a camera may give no sound at all.
final class LiveWithoutSoundTests: XCTestCase {
  private func word(_ desk: Desk, _ text: String) {
    desk.carriers[0].emit(.text(text))
    desk.clock.settle()
  }

  private func answered() -> Desk {
    let desk = Desk()
    desk.ringing()
    desk.carriers[0].pongs = true
    desk.answer()
    desk.activate()
    return desk
  }

  private let silentOpened = #"{"t":"opened","stream":1,"audio":false,"talk":true}"#
  private let waking = #"{"t":"state","stream":1,"state":"waking"}"#

  func testACameraWithoutSoundIsALiveCallThatListensToNothingAndCanTalk() {
    let desk = answered()
    word(desk, silentOpened)
    desk.clock.advance(30_000)
    XCTAssertEqual(desk.count("system end failed"), 0)
    XCTAssertEqual(desk.states.last?.status.state, .live)
    XCTAssertEqual(desk.states.last?.status.sound, .silent)
    desk.unmuteAndTalk()
    desk.speak()
    XCTAssertFalse(desk.carriers[0].voices.isEmpty)
  }

  func testAWakingCameraIsWaitedForLonger() {
    let desk = answered()
    word(desk, waking)
    desk.clock.advance(15_000)
    XCTAssertEqual(desk.count("system end failed"), 0)
    XCTAssertEqual(desk.states.last?.status.sound, .waking)
    word(desk, silentOpened)
    XCTAssertEqual(desk.states.last?.status.state, .live)
  }

  func testACameraThatNeverWakesEndsTheCallAfterTwentySeconds() {
    let desk = answered()
    word(desk, waking)
    desk.clock.advance(LiveCall.wakingMaxMs)
    XCTAssertEqual(desk.count("system end failed"), 1)
  }

  func testALineThatDoesNotOpenStillEndsTheCallSoon() {
    let desk = answered()
    desk.clock.advance(LiveCall.openMaxMs)
    XCTAssertEqual(desk.count("system end failed"), 1)
  }

  func testACameraWithoutSoundThatWentAwayIsLiveAgainOnceOpened() {
    let desk = answered()
    word(desk, silentOpened)
    for stream in 2...8 {
      word(desk, #"{"t":"ended","stream":\#(stream - 1),"reason":"source-lost","fallback":false}"#)
      XCTAssertEqual(desk.states.last?.status.state, .reconnecting)
      desk.clock.advance(1000)
      word(desk, #"{"t":"opened","stream":\#(stream),"audio":false,"talk":true}"#)
      desk.clock.advance(12_000)
      XCTAssertEqual(desk.states.last?.status.state, .live, "stream \(stream)")
    }
    XCTAssertEqual(desk.count("system end failed") + desk.count("system end remoteEnded"), 0)
  }

  func testAWakingCameraIsAlsoWaitedForWhenItIsOpenedAgain() {
    let desk = answered()
    word(desk, silentOpened)
    word(desk, #"{"t":"ended","stream":1,"reason":"source-lost","fallback":false}"#)
    desk.clock.advance(1000)
    word(desk, #"{"t":"state","stream":2,"state":"waking"}"#)
    desk.clock.advance(15_000)
    XCTAssertEqual(desk.count("system end failed"), 0)
    XCTAssertEqual(desk.states.last?.status.state, .reconnecting)
    word(desk, #"{"t":"opened","stream":2,"audio":false,"talk":true}"#)
    XCTAssertEqual(desk.states.last?.status.state, .live)
  }
}
