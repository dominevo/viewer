import Foundation
import XCTest

import LiveCallCarriers
@testable import LiveCallCore

@testable import LiveCallOwner

/// When a call says it needs a pass from the app, what it does with one, and how long it waits for it.
final class NeedsPassTests: XCTestCase {
  private let noCredential = DoorbellRing(uuid: Desk.first.uuid, callId: "cid-1", camera: 42, hubKey: nil)

  private func needs(_ desk: Desk) -> Bool? { desk.states.last?.needsPass }

  private func hand(_ desk: Desk, _ address: String = "http://192.168.1.5", token: String = "handed", livesMs: Int = 600_000) {
    XCTAssertNil(desk.calls.handPass(callId: "cid-1", address: address, token: Secret(token), camera: 42, livesMs: livesMs))
    desk.clock.settle()
  }

  private func unreachableOwn(_ desk: Desk) {
    desk.reply(status: nil, body: Data())
  }

  func testALifeThatIsNotOneIsRefused() {
    let desk = Desk()
    desk.ring(noCredential)
    for livesMs in [0, -1, Int.min] {
      XCTAssertEqual(
        desk.calls.handPass(callId: "cid-1", address: "https://hub.test", token: Secret("t"), camera: 42, livesMs: livesMs),
        "expired")
    }
    desk.clock.settle()
    XCTAssertEqual(needs(desk), true)
    XCTAssertEqual(desk.carriers.count, 0)
  }

  func testAFarEndIsHeldToAnHour() {
    let desk = Desk()
    desk.ring(noCredential)
    hand(desk, livesMs: Int.max)
    desk.carriers[0].pongs = true
    desk.greet()
    XCTAssertEqual(needs(desk), false)
    desk.clock.advance(PassNeed.livesMaxMs - PassNeed.renewBeforeMs + 1)
    XCTAssertEqual(needs(desk), true)
  }

  func testAPassOfAnotherCameraIsRefusedToTheApp() {
    let desk = Desk()
    desk.ring(noCredential)
    XCTAssertEqual(
      desk.calls.handPass(callId: "cid-1", address: "https://hub.test", token: Secret("t"), camera: 7, livesMs: 600_000),
      "camera")
    desk.clock.settle()
    XCTAssertEqual(desk.carriers.count, 0)
  }

  func testAnIPhoneWithAWorkingOwnPassNeverTakesOneFromTheApp() {
    let desk = Desk()
    desk.live()
    desk.reply(.answered)
    XCTAssertEqual(needs(desk), false)
    XCTAssertFalse(desk.states.contains { $0.needsPass })
    hand(desk)
    XCTAssertEqual(desk.carriers.count, 1)
    let asked = desk.tickets.count
    desk.carriers[0].drop()
    desk.clock.advance(1000)
    XCTAssertEqual(desk.offers.count, 0, "the handed address is not dialled")
    XCTAssertEqual(desk.tickets.count, asked + 1)
    XCTAssertEqual(desk.tickets.last?.value(forHTTPHeaderField: "Authorization"), "Bearer tok-s3cr3t")
  }

  func testAPhoneThatCannotAskSaysSoWhileItRings() {
    let desk = Desk()
    desk.ring(noCredential)
    XCTAssertEqual(needs(desk), true)
    hand(desk)
    XCTAssertEqual(needs(desk), false)
    XCTAssertEqual(desk.carriers.count, 1)
  }

  func testAQuestionThatIsStillOpenWantsNothing() {
    let desk = Desk()
    desk.ring()
    desk.answer()
    XCTAssertEqual(needs(desk), false)
    unreachableOwn(desk)
    XCTAssertEqual(needs(desk), true)
  }

  func testTheWaitForAPassHasItsOwnBoundFromTheAnswer() {
    let desk = Desk()
    desk.ring()
    unreachableOwn(desk)
    desk.clock.advance(60_000)
    desk.answer()
    desk.clock.advance(7999)
    XCTAssertEqual(desk.count("fail") + desk.count("fulfil"), 0)
    desk.clock.advance(1)
    XCTAssertEqual(desk.count("fail"), 1)
    XCTAssertEqual(needs(desk), false, "nothing is wanted once it is over")
  }

  func testAPassHandedLateStillHasTheTimeOfAConnection() {
    let desk = Desk()
    desk.ring()
    unreachableOwn(desk)
    desk.answer()
    desk.clock.advance(7500)
    hand(desk)
    desk.clock.advance(2000)
    XCTAssertEqual(desk.count("fail"), 0)
    desk.greet()
    XCTAssertEqual(desk.count("fulfil"), 1)
  }

  func testAHandedPassIsWantedAgainAMinuteBeforeItsEnd() {
    let desk = Desk()
    desk.ring(noCredential)
    hand(desk, livesMs: 100_000)
    desk.greet()
    desk.carriers[0].pongs = true
    desk.clock.advance(39_999)
    XCTAssertEqual(needs(desk), false)
    desk.clock.advance(1)
    XCTAssertEqual(needs(desk), true)
    hand(desk, token: "handed-again")
    XCTAssertEqual(needs(desk), false)
    XCTAssertEqual(desk.carriers.count, 1, "the line that is on stays")
  }

  func testAHandedPassTheHubRefusesIsWantedAgain() {
    let desk = Desk()
    desk.ticketStatus = 401
    desk.ring(noCredential)
    hand(desk, "https://hub.test")
    XCTAssertEqual(needs(desk), true)
    desk.ticketStatus = 200
    hand(desk, "https://hub.test", token: "good")
    XCTAssertEqual(needs(desk), false)
    XCTAssertEqual(desk.tickets.last?.value(forHTTPHeaderField: "Authorization"), "Bearer good")
  }

  func testAnOwnPassTheHubRefusesIsAskedAgainByThePhoneItself() {
    let desk = Desk()
    desk.ticketStatus = 401
    desk.ring()
    desk.reply()
    XCTAssertNotEqual(needs(desk), true)
    XCTAssertEqual(desk.asked, ["get cid-1", "get cid-1"])
    unreachableOwn(desk)
    XCTAssertEqual(needs(desk), true)
  }

  func testAnOwnAddressThatDiesInTheCallLetsTheAppHelp() {
    let desk = Desk()
    desk.live()
    desk.reply(.answered)
    desk.ticketStatus = nil
    desk.carriers[0].drop()
    desk.clock.advance(1000)
    desk.clock.advance(1000)
    XCTAssertEqual(needs(desk), true)
    hand(desk)
    XCTAssertEqual(needs(desk), false)
    XCTAssertEqual(desk.carriers.count, 2)
    XCTAssertEqual(desk.offers.count, 1, "the handed http address is reached by a data channel")
    desk.greet(1)
    desk.hear(1)
    XCTAssertEqual(desk.states.last?.status.state, .live)
  }

  func testALineThatDoesNotGetThroughInThreeSecondsWantsAPass() {
    let desk = Desk()
    desk.ring()
    desk.reply()
    desk.answer()
    desk.clock.advance(2999)
    XCTAssertEqual(needs(desk), false)
    desk.clock.advance(1)
    XCTAssertEqual(needs(desk), true)
    XCTAssertEqual(desk.count("fail"), 0, "the wait for a pass goes on")
    desk.clock.advance(5000)
    XCTAssertEqual(desk.count("fail"), 1)
  }

  func testAHubThatDoesNotKnowTheCallAsksNothingOfTheApp() {
    let desk = Desk()
    desk.ring()
    desk.reply(status: 404, body: Data(#"{"reason":"unknown"}"#.utf8))
    XCTAssertFalse(desk.states.contains { $0.needsPass })
  }

  func testASecondRingWantsItsOwnPass() {
    let desk = Desk()
    desk.live()
    let second = DoorbellRing(uuid: UUID(), callId: "cid-2", camera: 7, hubKey: nil)
    desk.ring(second)
    XCTAssertEqual(desk.states.last?.ring.callId, "cid-2")
    XCTAssertEqual(needs(desk), true)
    XCTAssertEqual(desk.states.last { $0.ring.callId == "cid-1" }?.needsPass, false)
  }

  func testOnlyAPhoneWithItsOwnPassTellsTheHubTheEndItself() {
    let own = Desk()
    own.ringing()
    XCTAssertEqual(own.states.last?.tellsHub, true, "said before the end can be")
    own.answer()
    own.end(.hungUp)
    XCTAssertEqual(own.states.last?.tellsHub, true)
    XCTAssertEqual(own.hangUps, 1)
    let without = Desk()
    without.ring(noCredential)
    hand(without)
    without.answer()
    without.end(.hungUp)
    XCTAssertFalse(without.states.contains { $0.tellsHub })
    XCTAssertEqual(without.hangUps, 0)
  }

  /// What leaves an answered call on: none of it is a hang-up.
  func testNothingThatLeavesTheCallOnHangsItUp() {
    let desk = Desk()
    desk.live()
    let second = DoorbellRing(uuid: UUID(), callId: "cid-2", camera: 7, hubKey: "slot")
    desk.ring(second)
    desk.end(.hungUp, second)
    XCTAssertEqual(desk.asked.filter { $0.hasPrefix("hangUp") }, ["hangUp cid-2"], "the declined one only")
    desk.deactivate()
    desk.activate()
    XCTAssertEqual(desk.hangUps, 1)
    XCTAssertNil(desk.states.last { $0.ring.callId == "cid-1" }?.end)
  }
}
