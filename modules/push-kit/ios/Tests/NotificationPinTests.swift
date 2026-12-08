import XCTest

@testable import PushKitCore

final class NotificationPinTests: XCTestCase {
  func testTheFirstNotificationIsShownAndPinned() {
    var pin = NotificationPin()
    XCTAssertEqual(pin.offer(identifier: "a", userInfo: ["k": 1]), .show)
    XCTAssertEqual(pin.identifier, "a")
  }

  func testANewerNotificationOfTheThreadDoesNotReplaceIt() {
    var pin = NotificationPin()
    _ = pin.offer(identifier: "a", userInfo: ["k": 1])
    XCTAssertEqual(pin.offer(identifier: "b", userInfo: ["k": 2]), .ignoreNewer)
    XCTAssertEqual(pin.identifier, "a")
    XCTAssertEqual(pin.userInfo["k"] as? Int, 1)
  }

  func testTheSameRequestAgainIsARefresh() {
    var pin = NotificationPin()
    _ = pin.offer(identifier: "a", userInfo: ["k": 1])
    XCTAssertEqual(pin.offer(identifier: "a", userInfo: ["k": 2]), .refresh)
    XCTAssertEqual(pin.userInfo["k"] as? Int, 2, "a refresh of the same request carries its current content")
    XCTAssertEqual(pin.actionSource(responseIdentifier: "a", responseUserInfo: [:]).userInfo["k"] as? Int, 2)
  }

  func testAnActionRunsFromThePinnedNotificationNotTheResponsesOwn() {
    var pin = NotificationPin()
    _ = pin.offer(identifier: "a", userInfo: ["k": 1])
    _ = pin.offer(identifier: "b", userInfo: ["k": 2])
    let source = pin.actionSource(responseIdentifier: "b", responseUserInfo: ["k": 2])
    XCTAssertEqual(source.identifier, "a")
    XCTAssertEqual(source.userInfo["k"] as? Int, 1)
  }

  func testAResponseBeforeAnyDrawUsesItsOwn() {
    let pin = NotificationPin()
    let source = pin.actionSource(responseIdentifier: "z", responseUserInfo: ["k": 9])
    XCTAssertEqual(source.identifier, "z")
    XCTAssertEqual(source.userInfo["k"] as? Int, 9)
  }
}
