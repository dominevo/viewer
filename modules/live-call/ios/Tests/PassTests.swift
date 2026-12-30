import XCTest

import LiveCallCarriers
import LiveCallCore

@testable import LiveCallOwner

/// Which address a call takes, and the pass it has during a long call.
final class PassOfACallTests: XCTestCase {
  private func ticketRequests(_ desk: Desk) -> [URLRequest] {
    desk.requests.filter { $0.url?.path.hasSuffix("auth.mintSocketTicket") == true }
  }

  func testALineThatDoesNotGetToTheHubIsDialledOnTheOtherAddress() {
    let desk = Desk()
    desk.ring()
    desk.reply()
    XCTAssertEqual(ticketRequests(desk).last?.url?.host, "asked.test")
    desk.carriers[0].drop()
    desk.answer()
    desk.clock.advance(1000)
    XCTAssertEqual(ticketRequests(desk).last?.url?.host, "hub.test")
    desk.greet(desk.carriers.count - 1)
    XCTAssertEqual(desk.count("fulfil"), 1)
  }

  func testALongCallAsksItsPassAgainAndReconnectsWithTheNewOne() {
    let desk = Desk()
    desk.live()
    desk.carriers[0].pongs = true
    desk.reply(.answered)
    desk.clock.advance(DoorbellCalls.passRenewMs)
    let again = Data(#"{"deviceId":42,"talk":true,"token":"tok-again","expiresAt":1,"hubBase":"https://hub.test"}"#.utf8)
    desk.reply(.get, body: again)
    desk.carriers[0].drop()
    desk.clock.advance(1000)
    XCTAssertEqual(desk.carriers.count, 2)
    XCTAssertEqual(ticketRequests(desk).last?.value(forHTTPHeaderField: "Authorization"), "Bearer tok-again")
    XCTAssertEqual(ticketRequests(desk).last?.url?.host, "asked.test", "a line that got to the hub keeps its way")
  }

  func testAPassIsNotAskedAgainOnceTheCallIsOver() {
    let desk = Desk()
    desk.live()
    desk.end(.hungUp)
    let asked = desk.asked.count
    desk.clock.advance(DoorbellCalls.passRenewMs * 2)
    XCTAssertEqual(desk.asked.count, asked)
  }

  func testAPassHandedInForAPublicHttpAddressIsRefusedAndSaid() {
    let desk = Desk()
    desk.ring(DoorbellRing(uuid: Desk.first.uuid, callId: "cid-1", camera: 42, hubKey: nil))
    let why = desk.calls.handPass(callId: "cid-1", address: "http://hub.example.com", token: Secret("t"), camera: 42, livesMs: 600_000)
    desk.clock.settle()
    XCTAssertEqual(why, "host")
    XCTAssertEqual(desk.carriers.count, 0)
    XCTAssertNil(desk.calls.handPass(callId: "cid-1", address: "http://192.168.1.5", token: Secret("t"), camera: 42, livesMs: 600_000))
    desk.clock.settle()
    XCTAssertEqual(desk.carriers.count, 1)
  }
}
