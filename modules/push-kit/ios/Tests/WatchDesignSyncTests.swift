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
    let body = try XCTUnwrap(WatchDesignSync.body([design("a", [.accessoryCircular])]))
    XCTAssertEqual(try XCTUnwrap(WatchDesignSync.decode(body)).designs.map(\.place), [.watch])
  }

  func testTheBodyRoundTripsTheDesigns() throws {
    let sent = [design("a", [.accessoryCircular]), design("b", [.accessoryInline, .accessoryCorner], tap: .primaryAction, device: 7)]
    let body = try XCTUnwrap(WatchDesignSync.body(sent))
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
}
