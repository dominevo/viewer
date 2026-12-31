import Foundation
import XCTest

import LiveCallCarriers
import LiveCallCore

@testable import LiveCallOwner

/// Which ends of an answered call are said to the person, and how often (planning#1756).
final class CallFailureTests: XCTestCase {
  private func failures(_ desk: Desk) -> [CallFailure] { desk.states.compactMap(\.failure) }

  func testAnAnsweredCallWithoutAPassCouldNotConnect() {
    let desk = Desk()
    desk.ring()
    desk.answer()
    XCTAssertEqual(failures(desk), [])
    desk.clock.advance(8000)
    XCTAssertEqual(failures(desk).last, .notConnected)
    XCTAssertEqual(desk.states.last?.end, "failed")
  }

  func testTheHubsNoAfterTheAnswerCouldNotConnect() {
    let desk = Desk()
    desk.ring()
    desk.answer()
    desk.reply(status: 404, body: Data(#"{"reason":"unknown"}"#.utf8))
    XCTAssertEqual(failures(desk), [], "a ring that was withdrawn is not a failure")
  }

  func testACallThatWasHeardAndLostSaysTheConnectionWasLost() {
    let desk = Desk()
    desk.live()
    desk.carriers[0].emit(.ended(.failed))
    desk.clock.advance(60_000)
    XCTAssertEqual(desk.states.last?.end, "connection-lost")
    XCTAssertEqual(desk.states.last?.failure, .lost)
  }

  func testWhatThePersonDidIsNoFailure() {
    for how in [RingEnd.hungUp, .cancelled, .answeredElsewhere, .reset] {
      let desk = Desk()
      desk.live()
      desk.end(how)
      XCTAssertEqual(failures(desk), [], "\(how)")
    }
  }

  func testARingThatFailsWhileItRingsSaysNothingUntilItIsAnswered() {
    let desk = Desk()
    desk.ring()
    desk.reply()
    desk.greet(features: #""sound","talk""#)
    XCTAssertEqual(failures(desk), [])
    desk.answer()
    XCTAssertEqual(desk.states.last?.failure, .notConnected)
  }

  func testTheTenMinutesAndAnotherCallAreNoFailures() {
    XCTAssertNil(CallFailure(.tooLong, wasLive: true))
    XCTAssertNil(CallFailure(.interrupted, wasLive: true))
    XCTAssertNil(CallFailure(.hungUp, wasLive: false))
    XCTAssertNil(CallFailure(.cancelled, wasLive: false))
    XCTAssertNil(CallFailure(.hub(.hungUp), wasLive: true))
    XCTAssertEqual(CallFailure(.audioUnavailable, wasLive: false), .notConnected)
    XCTAssertEqual(CallFailure(.hub(.goodbye("x")), wasLive: true), .lost)
    XCTAssertEqual(CallFailure(.hub(.refused("x")), wasLive: false), .notConnected)
  }

  func testAFailureIsToldOnceAndByANotificationOnlyWithoutTheApp() {
    var telling = FailureTelling()
    var posted = 0
    telling.tell("a", isAppOnScreen: true) { posted += 1 }
    telling.tell("a", isAppOnScreen: false) { posted += 1 }
    telling.tell("b", isAppOnScreen: false) { posted += 1 }
    telling.tell("b", isAppOnScreen: true) { posted += 1 }
    XCTAssertEqual(posted, 1)
  }

  /// An app started by the answer and already up: the answer is kept, so that JavaScript opens the page that says it.
  func testAFailureOnScreenIsThePagesToSay() {
    var telling = FailureTelling()
    telling.tell("a", isAppOnScreen: true) {}
    telling.tell("b", isAppOnScreen: false) {}
    XCTAssertTrue(telling.isSaidByPage("a"))
    XCTAssertFalse(telling.isSaidByPage("b"))
    XCTAssertFalse(telling.isSaidByPage("a call that did not fail"))
  }
}
