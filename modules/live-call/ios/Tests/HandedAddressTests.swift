import XCTest

@testable import LiveCallOwner

final class HandedAddressTests: XCTestCase {
  private func refusal(_ text: String) -> String? {
    if case .failure(let why) = HandedAddress.read(text) { return why.rawValue }
    return nil
  }

  func testHttpIsTakenOnlyForAPrivateOrMeshAddressOrALocalName() {
    for good in [
      "http://10.0.0.4:4480", "http://172.16.0.1", "http://172.31.255.1/", "http://192.168.1.5:80",
      "http://169.254.3.3", "http://100.64.0.7:4480", "http://hub.local", "http://Hub.LOCAL:4480",
      "http://[fd12:3456::1]:4480", "http://[fe80::1]", "https://hub.example.com", "https://203.0.113.5",
    ] { XCTAssertNil(refusal(good), good) }
    for bad in [
      "http://example.com", "http://203.0.113.5", "http://127.0.0.1", "http://[::1]", "http://172.32.0.1",
      "http://100.128.0.1", "http://[2001:db8::1]", "http://[::ffff:10.0.0.1]", "http://010.0.0.1", "http://10.1",
      "http://167772161", "http://hub.local.example.com", "http://.local", "http://local",
    ] { XCTAssertEqual(refusal(bad), "host", bad) }
  }

  func testWhatCouldBeReadTwoWaysIsRefused() {
    XCTAssertEqual(refusal("http://10.0.0.4@example.com"), "user-info")
    XCTAssertEqual(refusal("https://user:pw@hub.example.com"), "user-info")
    XCTAssertEqual(refusal("http://10.0.0.4:0"), "port")
    XCTAssertEqual(refusal("http://10.0.0.4:70000"), "port")
    XCTAssertEqual(refusal("http://10.0.0.4:8a"), "port")
    XCTAssertEqual(refusal("ws://10.0.0.4"), "scheme")
    XCTAssertEqual(refusal("10.0.0.4"), "scheme")
    for text in ["http://example.com\\@10.0.0.4", "http://10.0.0.4%2F.example.com", "http://[fe80::1%25en0]",
      "http://10.0.0.4?x", "http://10.0.0.4 /a", "http://１０.0.0.4"]
    { XCTAssertNotNil(refusal(text), text) }
  }
}
