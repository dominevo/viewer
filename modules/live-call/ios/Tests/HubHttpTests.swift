import Foundation
import XCTest

import LiveCallCore

@testable import LiveCallOwner

final class TalkRequestTests: XCTestCase {
  private let hub = URL(string: "https://hub.test/base/")!

  func testTheTalkSessionGoesOnInAHeaderAndNeverInTheAddress() throws {
    let renew = try XCTUnwrap(
      HubRequest.talk(address: hub, camera: 42, token: Secret("tok-s3cr3t"), renew: Secret("sid-s3cr3t")))
    XCTAssertEqual(renew.url?.absoluteString, "https://hub.test/base/addon/stream-broker/talk/42/session")
    XCTAssertEqual(renew.value(forHTTPHeaderField: "x-dominevo-talk-session"), "sid-s3cr3t")
    XCTAssertEqual(renew.value(forHTTPHeaderField: "Authorization"), "Bearer tok-s3cr3t")
    XCTAssertEqual(renew.httpMethod, "POST")
    let first = try XCTUnwrap(HubRequest.talk(address: hub, camera: 42, token: Secret("t"), renew: nil))
    XCTAssertNil(first.value(forHTTPHeaderField: "x-dominevo-talk-session"))
  }

  func testTheAnswerOfTheTalkPlane() {
    XCTAssertEqual(HubRequest.talkReply(status: 201, body: Data(#"{"sid":"abc"}"#.utf8)), .granted(Secret("abc")))
    XCTAssertEqual(
      HubRequest.talkReply(status: 409, body: Data(#"{"reason":"busy"}"#.utf8)), .refused(status: 409, reason: "busy"))
    XCTAssertEqual(HubRequest.talkReply(status: nil, body: Data()), .refused(status: nil, reason: nil))
  }
}

final class HubAccessTests: XCTestCase {
  private func access(_ address: String = "https://hub.test", isOver: @escaping () -> Bool = { false }, sent: @escaping (URLRequest) -> Void, body: String) -> HubAccess {
    let pass = CallPass(address: URL(string: address)!, camera: 42, token: Secret("tok"))
    return HubRequest.access(
      pass,
      send: { request, answered in
        sent(request)
        answered(200, Data(body.utf8))
      }, isOver: isOver)
  }

  func testATicketAndAChannelAreAskedOfTheHubsProceduresWithThePass() throws {
    var requests: [URLRequest] = []
    var ticket: Secret?
    access(sent: { requests.append($0) }, body: #"{"result":{"data":{"json":{"ticket":"t1","expiresAt":1}}}}"#)
      .ticket { ticket = $0 }
    XCTAssertEqual(ticket, Secret("t1"))
    XCTAssertEqual(requests[0].url?.absoluteString, "https://hub.test/trpc/auth.mintSocketTicket")
    XCTAssertEqual(requests[0].value(forHTTPHeaderField: "Authorization"), "Bearer tok")
    XCTAssertEqual(
      String(data: try XCTUnwrap(requests[0].httpBody), encoding: .utf8),
      #"{"json":{"addonId":"stream-broker","prefix":"live-ws"}}"#)

    requests = []
    var answer: Secret?
    access("http://hub.test", sent: { requests.append($0) }, body: #"{"result":{"data":{"json":{"ticket":"t2","answer":"sdp"}}}}"#)
      .channel(Secret("offer")) { answer = $0 }
    XCTAssertEqual(answer, Secret("sdp"))
    XCTAssertEqual(requests.map { $0.url!.path }, ["/trpc/auth.mintSocketTicket", "/trpc/auth.openMediaChannel"])
    XCTAssertEqual(
      String(data: try XCTUnwrap(requests[1].httpBody), encoding: .utf8),
      #"{"json":{"addonId":"stream-broker","offer":"offer","prefix":"live-ws","ticket":"t2"}}"#)
  }

  func testNothingIsAskedOnceTheCallIsOver() {
    var requests = 0
    var ticket: Secret? = Secret("x")
    access(isOver: { true }, sent: { _ in requests += 1 }, body: "{}").ticket { ticket = $0 }
    XCTAssertNil(ticket)
    XCTAssertEqual(requests, 0)
  }
}

final class PassOutcomeTests: XCTestCase {
  private func read(_ status: Int?, _ body: String, asked: String? = "https://asked.test") -> PassOutcome {
    PassOutcome.read(status: status, body: Data(body.utf8), camera: 42, asked: asked.flatMap(URL.init(string:)))
  }

  private func pass(camera: Int = 42, hubBase: String = "https://hub.test") -> String {
    #"{"deviceId":\#(camera),"talk":true,"token":"tok","expiresAt":1,"hubBase":"\#(hubBase)"}"#
  }

  func testEachAnswerOfTheHubHasItsOwnOutcome() {
    XCTAssertEqual(read(404, #"{"reason":"unknown"}"#), .unknown)
    XCTAssertEqual(read(404, "Not Found"), .unreachable)
    XCTAssertEqual(read(403, #"{"reason":"scope"}"#), .scope)
    XCTAssertEqual(read(403, #"{"reason":"no-access"}"#), .noAccess)
    XCTAssertEqual(read(401, "{}"), .scope)
    XCTAssertEqual(read(nil, ""), .unreachable)
    XCTAssertEqual(read(502, ""), .unreachable)
    XCTAssertEqual(read(200, "<html>"), .malformed)
    XCTAssertEqual(read(200, pass(camera: 7)), .malformed)
  }

  func testThePassIsUsedOverHttpsOnly() {
    let body = { (base: String) in self.pass(hubBase: base) }
    let used = { (outcome: PassOutcome) -> String? in if case .pass(let pass) = outcome { return pass.address.absoluteString } else { return nil } }
    XCTAssertEqual(used(read(200, body("https://named.test"))), "https://asked.test")
    XCTAssertEqual(used(read(200, body("https://named.test"), asked: nil)), "https://named.test")
    XCTAssertEqual(used(read(200, body("http://named.test"))), "https://asked.test")
    XCTAssertEqual(read(200, body("http://named.test"), asked: nil), .malformed)
  }

  func testAHubThatNamesNoAddressIsUsedAtTheOneThatAnswered() {
    let body = #"{"deviceId":42,"talk":true,"token":"tok","expiresAt":1}"#
    guard case .pass(let pass) = read(200, body) else { return XCTFail("\(read(200, body))") }
    XCTAssertEqual(pass.address.absoluteString, "https://asked.test")
    XCTAssertNil(pass.other)
    XCTAssertEqual(read(200, body, asked: nil), .malformed, "no address at all")
  }

  func testTheAddressThatAnsweredComesBeforeTheOneTheHubNames() {
    guard case .pass(let pass) = read(200, pass(hubBase: "https://named.test")) else { return XCTFail() }
    XCTAssertEqual(pass.address.absoluteString, "https://asked.test")
    XCTAssertEqual(pass.other?.absoluteString, "https://named.test")
    guard case .pass(let same) = read(200, self.pass(hubBase: "https://asked.test")) else { return XCTFail() }
    XCTAssertNil(same.other)
  }
}
