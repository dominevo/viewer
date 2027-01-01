import XCTest

@testable import DominevoMediaDeviceCore

final class WindowRulesTests: XCTestCase {
  private let screen = ProbedRect(x: 0, y: 0, width: 390, height: 844)

  func testAHigherLevelIsOnTopWhateverTheListSays() {
    XCTAssertEqual(topDownOrder(levels: [10, 0, 0]), [0, 2, 1])
  }

  func testWithinOneLevelTheLaterWindowIsOnTop() {
    XCTAssertEqual(topDownOrder(levels: [0, 0, 0]), [2, 1, 0])
  }

  func testAWindowCoversTheScreenOnlyWhenItHoldsAllOfIt() {
    XCTAssertTrue(coversScreen(window: screen, screen: screen))
    XCTAssertFalse(coversScreen(window: ProbedRect(x: 0, y: 0, width: 390, height: 219), screen: screen))
    XCTAssertFalse(coversScreen(window: ProbedRect(x: 10, y: 0, width: 390, height: 844), screen: screen))
  }
}
