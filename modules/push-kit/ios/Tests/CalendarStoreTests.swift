import XCTest

@testable import PushKitCore

final class CalendarStoreTests: XCTestCase {
  func testASignedOutFileKeepsItsSlotSoAnotherHubIsNeverRead() {
    let file = CalendarCacheFile(
      slot: "hub-a", calendars: [CalendarInfo(id: "c", name: "C", colorHex: "#FF0000", source: .hub)],
      calendarsUpdatedAt: Date(timeIntervalSince1970: 1),
      ranges: ["r": CalendarCachedRange(events: [], updatedAt: Date(timeIntervalSince1970: 1))])
    let cleared = file.cleared()
    XCTAssertEqual(cleared.slot, "hub-a", "an unstamped file reads the first usable credential: another hub's")
    XCTAssertTrue(cleared.calendars.isEmpty)
    XCTAssertTrue(cleared.ranges.isEmpty)
    XCTAssertNil(cleared.calendarsUpdatedAt)
  }

  func testACacheWrittenBeforeVisibleAndTruncatedExistedStillReads() throws {
    let old = Data(
      ##"{"calendars":[{"id":"c","name":"C","colorHex":"#FF0000","source":"hub"}],"ranges":{"r":{"events":[],"updatedAt":1}}}"##.utf8)
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .secondsSince1970
    let file = try decoder.decode(CalendarCacheFile.self, from: old)
    XCTAssertTrue(file.calendars[0].visible)
    XCTAssertFalse(file.ranges["r"]?.truncated ?? true)
  }
}
