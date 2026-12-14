import XCTest

@testable import PushKitCore

final class StaleGuardTests: XCTestCase {
  func testAnAnswerFromAnOlderGenerationIsDropped() {
    var guardian = StaleGuard()
    let token = guardian.current
    XCTAssertTrue(guardian.isCurrent(token))
    guardian.advance()
    XCTAssertFalse(guardian.isCurrent(token))
    XCTAssertTrue(guardian.isCurrent(guardian.current))
  }
}
