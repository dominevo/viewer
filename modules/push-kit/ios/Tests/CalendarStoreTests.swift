import XCTest

@testable import PushKitCore

final class CalendarStoreTests: XCTestCase {
  /// Pairing, signing out and a new hub reload these: a kind left out keeps drawing the old hub.
  func testEveryKindThatDrawsTheHubsDaysIsReloaded() {
    XCTAssertTrue(CalendarStore.widgetKinds.contains("DominevoTwoDays"))
    XCTAssertTrue(CalendarStore.widgetKinds.contains("DominevoWeather"))
  }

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

  /// A configuration's lookup (planning#1443) answers from the list last read only when the hub answered once and the
  /// list names every picked calendar; anything else is the hub's to answer.
  func testTheHeldCalendarsAnswerALookupOnlyWhenTheyNameEveryPick() {
    let calendars = [
      CalendarInfo(id: "home", name: "Home", colorHex: "#FF0000", source: .hub),
      CalendarInfo(id: "work", name: "Work", colorHex: "#00FF00", source: .hub, visible: false),
    ]
    let answered = CalendarCacheFile(slot: "hub-a", calendars: calendars, calendarsUpdatedAt: Date(timeIntervalSince1970: 1))
    XCTAssertEqual(answered.heldCalendars(naming: ["home", "work"]), calendars, "however old the list is")
    XCTAssertEqual(answered.heldCalendars(naming: []), calendars)
    XCTAssertNil(answered.heldCalendars(naming: ["home", "garden"]), "a pick the list does not hold: the hub is asked")
    XCTAssertNil(CalendarCacheFile(slot: "hub-a", calendars: calendars).heldCalendars(naming: ["home"]), "never answered by a hub")
    XCTAssertNil(answered.cleared().heldCalendars(naming: ["home"]), "a signed-out file holds nothing")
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
