import XCTest

@testable import PushKitCore

final class WatchDesignSyncTests: XCTestCase {
  private func design(
    _ id: String, _ families: [WidgetSizeClass], tap: WidgetTap = .openApp, device: Int = 0, place: WidgetPlace = .watch
  ) -> WidgetDesign {
    var sizes: [WidgetSizeClass: WidgetNode] = [:]
    for family in families { sizes[family] = .spacer }
    return WidgetDesign(
      id: id, name: "Design \(id)", families: families, sources: device > 0 ? [WidgetSource(deviceId: device)] : [], sizes: sizes,
      place: place, tap: tap)
  }

  func testOnlyDesignsPlacedOnTheWatchAreSentWhateverTheirFamilies() {
    let list = WidgetDesignList(designs: [
      design("home", [.small, .medium], place: .home), design("lock", [.accessoryCircular, .accessoryRectangular], place: .lock),
      design("watch", [.accessoryCircular, .accessoryRectangular]), design("mixed", [.large, .accessoryCorner]),
    ])
    XCTAssertEqual(WatchDesignSync.forWatch(list).map(\.id), ["watch", "mixed"])
  }

  func testAWatchDesignWithNoFaceFamilyIsStillNotDrawable() {
    XCTAssertFalse(WatchDesignSync.drawable(design("wrong", [.small])))
    XCTAssertTrue(WatchDesignSync.drawable(design("right", [.accessoryInline])))
  }

  func testThePhoneListsHomeAndLockAndNeverTheWatch() {
    XCTAssertTrue(design("h", [.small], place: .home).isOnPhone)
    XCTAssertTrue(design("l", [.accessoryCircular], place: .lock).isOnPhone)
    XCTAssertFalse(design("w", [.accessoryCircular], place: .watch).isOnPhone)
  }

  func testThePlaceTravelsToTheWatch() throws {
    let body = try XCTUnwrap(WatchDesignSync.body([design("a", [.accessoryCircular])], sentAt: 1))
    XCTAssertEqual(try XCTUnwrap(WatchDesignSync.decode(body)).designs.map(\.place), [.watch])
  }

  func testTheBodyRoundTripsTheDesigns() throws {
    let sent = [design("a", [.accessoryCircular]), design("b", [.accessoryInline, .accessoryCorner], tap: .primaryAction, device: 7)]
    let body = try XCTUnwrap(WatchDesignSync.body(sent, sentAt: 1))
    XCTAssertEqual(body["kind"] as? String, WatchDesignSync.watchKind)
    let received = try XCTUnwrap(WatchDesignSync.decode(body))
    XCTAssertEqual(received.designs, sent)
  }

  func testAForeignBodyIsNotAList() {
    XCTAssertNil(WatchDesignSync.decode(["kind": "watch-calendar-selection", "designs": "{}"]))
    XCTAssertNil(WatchDesignSync.decode(["kind": WatchDesignSync.watchKind]))
    XCTAssertNil(WatchDesignSync.decode(["kind": WatchDesignSync.watchKind, "designs": "nope"]))
  }

  func testTheListIsResentOnlyWhenItChangedAndTheFirstSendAlwaysGoes() {
    let a = [design("a", [.accessoryCircular])]
    XCTAssertTrue(WatchDesignSync.changed(a, since: nil))
    XCTAssertTrue(WatchDesignSync.changed([], since: nil))
    XCTAssertFalse(WatchDesignSync.changed(a, since: a))
    XCTAssertTrue(WatchDesignSync.changed(a + [design("b", [.accessoryInline])], since: a))
    XCTAssertTrue(WatchDesignSync.changed([], since: a))
  }

  private func link(activated: Bool = true, paired: Bool = true, installed: Bool = true, reachable: Bool = false, priority: Int = 0) -> WatchLink {
    WatchLink(activated: activated, paired: paired, installed: installed, reachable: reachable, priorityLeft: priority)
  }

  func testTheListGoesDirectlyToAnOpenAppElseWithPriorityWhileThereIsAnyElseInTheQueue() {
    XCTAssertEqual(WatchDesignPlan.make(link(reachable: true, priority: 5)), .send(.direct))
    XCTAssertEqual(WatchDesignPlan.make(link(priority: 5)), .send(.priority))
    XCTAssertEqual(WatchDesignPlan.make(link(priority: 0)), .send(.queued))
  }

  func testAListThatCannotGoSaysWhy() {
    XCTAssertEqual(WatchDesignPlan.make(link(activated: false, reachable: true)), .blocked(.notReady))
    XCTAssertEqual(WatchDesignPlan.make(link(paired: false)), .blocked(.noWatch))
    XCTAssertEqual(WatchDesignPlan.make(link(installed: false, reachable: true, priority: 5)), .blocked(.noWatch))
  }

  /// The direct message and its queued copy are one list; an older list that comes late must not replace a newer one.
  func testTheWatchTakesAListOnceAndNeverAnOlderOne() throws {
    let body = try XCTUnwrap(WatchDesignSync.body([], sentAt: 20))
    XCTAssertTrue(WatchDesignSync.isNewer(body, than: nil))
    XCTAssertTrue(WatchDesignSync.isNewer(body, than: 10))
    XCTAssertFalse(WatchDesignSync.isNewer(body, than: 20))
    XCTAssertFalse(WatchDesignSync.isNewer(body, than: 30))
  }

  func testOnlyTheTransferOfTheLastListEndsItsWait() {
    let waiting = WatchDesignSendState(status: .waiting, sentAt: 20, count: 2)
    XCTAssertEqual(waiting.finished(sentAt: 10, failed: true), waiting, "a cancelled older list says nothing")
    XCTAssertEqual(waiting.finished(sentAt: 20, failed: false).status, .delivered)
    XCTAssertEqual(waiting.finished(sentAt: 20, failed: true).status, .failed)
    XCTAssertEqual(waiting.finished(sentAt: 20, failed: false).body["status"] as? String, "delivered")
  }
}
