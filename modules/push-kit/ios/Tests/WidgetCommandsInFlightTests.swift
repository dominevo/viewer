import XCTest

@testable import PushKitCore

/// The commands a widget is still waiting on (planning#1819): a timeline drawn while one runs keeps that button's wait.
final class WidgetCommandsInFlightTests: XCTestCase {
  func testACommandIsInFlightOnlyBetweenItsBeginAndItsEnd() {
    let flights = WidgetCommandsInFlight()
    XCTAssertFalse(flights.contains("a"))
    flights.begin("a")
    XCTAssertTrue(flights.contains("a"))
    flights.end("a")
    XCTAssertFalse(flights.contains("a"))
  }

  func testOneCommandEndingLeavesTheOthersWaiting() {
    let flights = WidgetCommandsInFlight()
    flights.begin("a")
    flights.begin("b")
    flights.end("a")
    XCTAssertFalse(flights.contains("a"))
    XCTAssertTrue(flights.contains("b"))
  }

  func testTheSameCommandTappedTwiceWaitsUntilBothEnded() {
    let flights = WidgetCommandsInFlight()
    flights.begin("a")
    flights.begin("a")
    flights.end("a")
    XCTAssertTrue(flights.contains("a"))
    flights.end("a")
    XCTAssertFalse(flights.contains("a"))
  }

  func testAnEndWithoutABeginChangesNothing() {
    let flights = WidgetCommandsInFlight()
    flights.end("a")
    flights.begin("a")
    XCTAssertTrue(flights.contains("a"))
  }

  func testAnUnreadableCommandIsNeverInFlight() {
    let flights = WidgetCommandsInFlight()
    flights.begin("")
    XCTAssertFalse(flights.contains(""))
  }

  func testBeginsAndEndsFromManyThreadsBalance() {
    let flights = WidgetCommandsInFlight()
    DispatchQueue.concurrentPerform(iterations: 200) { index in
      let key = "k\(index % 4)"
      flights.begin(key)
      flights.end(key)
    }
    XCTAssertFalse((0..<4).contains { flights.contains("k\($0)") })
  }
}
