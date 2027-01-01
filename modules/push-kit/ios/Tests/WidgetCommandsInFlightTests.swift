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

  /// The wait is the COMMAND's, not its spelling: the same command written with its keys in another order is the same wait.
  func testTheSameCommandInAnotherKeyOrderIsTheSameWait() {
    let waits = WidgetCommandsInFlight()
    let written = #"{"ref":{"kind":"device","deviceId":7},"action":"turnOn","slot":"hub-a"}"#
    let reordered = #"{"slot":"hub-a","action":"turnOn","ref":{"deviceId":7,"kind":"device"}}"#
    waits.begin(written)
    XCTAssertTrue(waits.contains(reordered))
    XCTAssertFalse(waits.contains(#"{"slot":"hub-a","action":"turnOff","ref":{"deviceId":7,"kind":"device"}}"#), "another command")
    waits.end(reordered)
    XCTAssertFalse(waits.contains(written))
    waits.begin("not json")
    XCTAssertTrue(waits.contains("not json"), "a string that is no object is its own key, as before")
  }
}
