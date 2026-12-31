import XCTest

@testable import LiveCallOwner

final class HandedAddressTests: XCTestCase {
  private func refusal(_ text: String) -> String? {
    if case .failure(let why) = HandedAddress.read(text) { return why.rawValue }
    return nil
  }

  func testHttpIsTakenOnlyForAPrivateOrMeshAddressOrAHomeName() throws {
    for good in try Vectors.addresses("taken") { XCTAssertNil(refusal(good), good) }
    for bad in try Vectors.addresses("host") { XCTAssertEqual(refusal(bad), "host", bad) }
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
