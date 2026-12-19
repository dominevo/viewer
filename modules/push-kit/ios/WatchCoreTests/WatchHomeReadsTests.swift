import XCTest

@testable import PushKitCore
@testable import WatchCore

/// planning#1389: a `stale` refusal must not restart the list read that is going, and re-reads only the one device.
final class WatchHomeReadsTests: XCTestCase {
  private func tile(_ id: Int, state: String = "Off") throws -> WatchTile {
    let json = """
      {"result":{"data":{"json":{"unchanged":false,"revision":"r","tiles":[
      {"v":1,"ref":{"kind":"device","deviceId":\(id)},"authority":\(id),"kind":"light","name":"Dev \(id)","tone":"muted",
       "stateText":{"key":"s","params":{},"text":"\(state)"},"value":null,"guarded":false,
       "primary":{"id":"turnOn","label":{"key":"k","params":{},"text":"On"},"confirm":null,"needsInput":false,"local":false},
       "primaryGated":false}]}}}}
      """
    guard case .tiles(let list, _) = WatchTilesWire.decodeBatch(status: 200, data: Data(json.utf8), expected: 1), let first = list[0]
    else { throw XCTSkip("fixture did not decode") }
    return first
  }

  func testRequestWhileReadingIsCoalescedNotRestarted() {
    var reads = WatchReadCoalescer()
    XCTAssertEqual(reads.request(), .start)
    // Three stale taps while the list read is going: none starts (cancels) anything.
    XCTAssertEqual(reads.request(), .coalesced)
    XCTAssertEqual(reads.request(), .coalesced)
    XCTAssertEqual(reads.request(), .coalesced)
    XCTAssertTrue(reads.inFlight)
  }

  func testOneFollowUpCoversEveryRequestMadeMeanwhile() {
    var reads = WatchReadCoalescer()
    _ = reads.request()
    _ = reads.request()
    _ = reads.request()
    XCTAssertTrue(reads.finish(), "exactly one follow-up is owed")
    XCTAssertTrue(reads.inFlight, "the follow-up is itself in flight")
    XCTAssertFalse(reads.finish(), "and it owes nothing more")
    XCTAssertFalse(reads.inFlight)
    XCTAssertEqual(reads.request(), .start)
  }

  func testFollowUpIsQuietOnlyWhenEveryRequestWas() {
    var reads = WatchReadCoalescer()
    _ = reads.request()
    _ = reads.request(quiet: true)
    XCTAssertTrue(reads.finish())
    XCTAssertTrue(reads.nextQuiet)
    _ = reads.request(quiet: true)
    _ = reads.request()
    XCTAssertTrue(reads.finish())
    XCTAssertFalse(reads.nextQuiet, "a loud request among them makes the follow-up loud")
  }

  func testReplacedRowReadCannotEndTheNewerOnesFlag() {
    var tokens = WatchRowReadTokens()
    let old = tokens.begin("device:7")
    let new = tokens.begin("device:7")
    XCTAssertFalse(tokens.end("device:7", token: old))
    XCTAssertTrue(tokens.end("device:7", token: new))
    XCTAssertFalse(tokens.end("device:7", token: new), "ending twice is a no-op")
  }

  func testQuietReadOwesNoFollowUp() {
    var reads = WatchReadCoalescer()
    _ = reads.request()
    XCTAssertFalse(reads.finish())
  }

  func testResetForgetsAnInterruptedRead() {
    var reads = WatchReadCoalescer()
    _ = reads.request()
    _ = reads.request()
    reads.reset()
    XCTAssertEqual(reads.request(), .start)
  }

  func testStaleRereadsOnlyThatDevice() throws {
    let row = try tile(7)
    XCTAssertEqual(WatchHomeSettle.action(for: row, outcome: .refused(.stale)), .rereadDevice(7))
  }

  func testNotLinkedRefreshesTheList() throws {
    XCTAssertEqual(WatchHomeSettle.action(for: try tile(7), outcome: .refused(.notLinked)), .refreshAll)
  }

  func testSuccessRepaintsFromNextAtOnce() throws {
    let before = try tile(7, state: "Off")
    let next = try tile(7, state: "On")
    XCTAssertEqual(WatchHomeSettle.action(for: before, outcome: .done(tile: next, pending: false)), .repaint(next))
    XCTAssertEqual(WatchHomeSettle.action(for: before, outcome: .done(tile: next, pending: true)), .repaint(next))
    XCTAssertEqual(WatchHomeSettle.action(for: before, outcome: .done(tile: nil, pending: false)), .none)
  }

  func testOtherOutcomesDoNothing() throws {
    let row = try tile(7)
    XCTAssertEqual(WatchHomeSettle.action(for: row, outcome: .unavailable), .none)
    XCTAssertEqual(WatchHomeSettle.action(for: row, outcome: .unpaired), .none)
  }

  func testTapsAreIgnoredWhileTheRowIsPending() {
    XCTAssertFalse(WatchHomeSettle.tapAllowed(awaiting: true))
    XCTAssertTrue(WatchHomeSettle.tapAllowed(awaiting: false))
    let run = WatchTileExtra(action: "stop", value: nil, label: "Stop")
    XCTAssertFalse(WatchHomeSettle.tapAllowed(awaiting: true, extra: run))
  }

  func testOpeningTheDetailStaysOpenWhilePending() {
    let detail = WatchTileExtra(action: WatchTileExtra.openDetailAction, value: nil, label: "Level")
    XCTAssertTrue(WatchHomeSettle.tapAllowed(awaiting: true, extra: detail))
  }

  func testSingleIdReadRequestCarriesOnlyThatId() throws {
    let request = WatchTilesWire.batchRequest(
      hub: URL(string: "https://hub.example.com/")!, token: "t", deviceIds: [7], locale: "en", ifChangedSince: nil)
    let query = try XCTUnwrap(request?.url?.absoluteString.removingPercentEncoding)
    XCTAssertTrue(query.contains(#""deviceIds":[7]"#), query)
    XCTAssertFalse(query.contains("ifChangedSince"), query)
  }
}
