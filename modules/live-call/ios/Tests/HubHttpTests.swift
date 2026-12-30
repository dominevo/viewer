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
