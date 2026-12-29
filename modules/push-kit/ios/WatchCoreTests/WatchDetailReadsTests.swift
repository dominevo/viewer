import XCTest

@testable import WatchCore

/// planning#1735: a slow lock is moving and its page reads the detail again until it has moved. A refresh of the home in
/// that time must not take the read's place: the spinner would clear over the old state.
final class WatchDetailReadsTests: XCTestCase {
  func testTheHomesRefreshLeavesAnAwaitedReadAlone() {
    var reads = WatchDetailReads()
    let awaited = reads.beginAwaited()
    XCTAssertFalse(reads.followsHome)
    XCTAssertTrue(reads.isCurrent(awaited), "the read goes on")
    XCTAssertTrue(reads.end(awaited), "and it is the one that ends the spinner")
    XCTAssertTrue(reads.followsHome, "from then on the page follows the home again")
  }

  func testTheHomesRefreshReadsThePageWhenNothingIsAwaited() {
    var reads = WatchDetailReads()
    XCTAssertTrue(reads.followsHome)
    _ = reads.begin()
    XCTAssertTrue(reads.followsHome, "a plain read is replaced, as before")
  }

  func testAPlainReadTakesTheAwaitedOnesPlace() {
    var reads = WatchDetailReads()
    let awaited = reads.beginAwaited()
    let plain = reads.begin()
    XCTAssertFalse(reads.isCurrent(awaited))
    XCTAssertTrue(reads.isCurrent(plain))
    XCTAssertTrue(reads.followsHome)
  }

  func testAReplacedAwaitedReadDoesNotEndTheNewerOnesSpinner() {
    var reads = WatchDetailReads()
    let first = reads.beginAwaited()
    let second = reads.beginAwaited()
    XCTAssertFalse(reads.end(first))
    XCTAssertFalse(reads.followsHome, "the second command is still awaited")
    XCTAssertTrue(reads.end(second))
  }

  func testLeavingThePageAwaitsNothing() {
    var reads = WatchDetailReads()
    let awaited = reads.beginAwaited()
    reads.stop()
    XCTAssertTrue(reads.followsHome)
    XCTAssertFalse(reads.isCurrent(awaited))
    XCTAssertFalse(reads.end(awaited))
  }

  /// The page and the model are not compiled here: the wiring is read from their source.
  func testTheContainersPageFollowsTheHomeThroughThatRule() throws {
    let watch = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("Watch")
    let view = try String(contentsOf: watch.appendingPathComponent("WatchHomeView.swift"), encoding: .utf8)
    XCTAssertTrue(view.contains(".onChange(of: model.thumbnailEpoch) { detail.followHome() }"))
    let model = try String(contentsOf: watch.appendingPathComponent("WatchDetailModel.swift"), encoding: .utf8)
    let follow = try XCTUnwrap(model.components(separatedBy: "func followHome() {").dropFirst().first)
    XCTAssertTrue(follow.prefix(120).contains("guard reads.followsHome else { return }"))
    XCTAssertTrue(model.contains("let mine = reads.beginAwaited()"))
  }
}
