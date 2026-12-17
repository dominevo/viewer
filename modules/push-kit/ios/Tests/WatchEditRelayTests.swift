import XCTest

@testable import PushKitCore

final class WatchEditRelayTests: XCTestCase {
  private func edit(_ id: String) -> [String: Any] { ["kind": "watch-fav-edit", "editId": id] }
  private func ids(_ bodies: [[String: Any]]) -> [String] { bodies.compactMap { $0["editId"] as? String } }

  func testEditsBeforeJavaScriptObservesAreHeldAndFlushedInOrder() {
    let relay = WatchEditRelay()
    relay.deliver(edit("a"))
    relay.deliver(edit("b"))
    var got: [[String: Any]] = []
    relay.attach { got.append($0) }
    XCTAssertEqual(ids(got), ["a", "b"])
    relay.deliver(edit("c"))
    XCTAssertEqual(ids(got), ["a", "b", "c"])
  }

  func testDetachHoldsAgainAndNothingIsFlushedTwice() {
    let relay = WatchEditRelay()
    var got: [[String: Any]] = []
    relay.attach { got.append($0) }
    relay.detach()
    XCTAssertFalse(relay.isListening)
    relay.deliver(edit("a"))
    XCTAssertTrue(got.isEmpty)
    var again: [[String: Any]] = []
    relay.attach { again.append($0) }
    XCTAssertEqual(ids(again), ["a"])
    relay.detach()
    relay.attach { again.append($0) }
    XCTAssertEqual(ids(again), ["a"], "a flushed edit is not held a second time")
  }

  func testOtherMessagesAreNotHeld() {
    let relay = WatchEditRelay()
    relay.deliver(["kind": "watch-pair-undelivered"])
    relay.deliver(["kind": "watch-state"])
    var got: [[String: Any]] = []
    relay.attach { got.append($0) }
    XCTAssertTrue(got.isEmpty)
    relay.deliver(["kind": "watch-state"])
    XCTAssertEqual(got.count, 1)
  }

  func testTheQueueIsBoundedAndDropsTheOldest() {
    let relay = WatchEditRelay()
    for index in 0..<(WatchEditRelay.maxHeld + 3) { relay.deliver(edit("e\(index)")) }
    var got: [[String: Any]] = []
    relay.attach { got.append($0) }
    XCTAssertEqual(got.count, WatchEditRelay.maxHeld)
    XCTAssertEqual(ids(got).first, "e3")
  }
}
