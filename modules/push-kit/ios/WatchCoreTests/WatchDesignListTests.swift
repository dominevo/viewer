import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchDesignListTests: XCTestCase {
  private func design(_ id: String, _ families: [WidgetSizeClass], tap: WidgetTap = .openApp, device: Int = 0) -> WidgetDesign {
    var sizes: [WidgetSizeClass: WidgetNode] = [:]
    for family in families { sizes[family] = .spacer }
    return WidgetDesign(
      id: id, name: "Design \(id)", families: families, sources: device > 0 ? [WidgetSource(deviceId: device)] : [], sizes: sizes, tap: tap)
  }

  private func read(_ designs: [WidgetDesign]) -> WidgetDesignRead {
    designs.isEmpty ? .empty(WidgetDesignList(designs: [])) : .designs(WidgetDesignList(designs: designs))
  }

  func testOnlyDesignsAWatchFaceCanDrawAreSent() {
    let list = WidgetDesignList(designs: [
      design("home", [.small, .medium]), design("lock", [.accessoryCircular, .accessoryRectangular]),
      design("mixed", [.large, .accessoryCorner]),
    ])
    XCTAssertEqual(WatchDesignList.forWatch(list).map(\.id), ["lock", "mixed"])
  }

  func testTheBodyRoundTripsTheDesigns() throws {
    let sent = [design("a", [.accessoryCircular]), design("b", [.accessoryInline, .accessoryCorner], tap: .primaryAction, device: 7)]
    let body = try XCTUnwrap(WatchDesignList.body(sent))
    XCTAssertEqual(body["kind"] as? String, WatchDesignList.watchKind)
    let received = try XCTUnwrap(WatchDesignList.decode(body))
    XCTAssertEqual(received.designs, sent)
  }

  func testAForeignBodyIsNotAList() {
    XCTAssertNil(WatchDesignList.decode(["kind": "watch-calendar-selection", "designs": "{}"]))
    XCTAssertNil(WatchDesignList.decode(["kind": WatchDesignList.watchKind]))
    XCTAssertNil(WatchDesignList.decode(["kind": WatchDesignList.watchKind, "designs": "nope"]))
  }

  func testOnlyADesignThatOffersTheFamilyFits() {
    let designs = [design("circle", [.accessoryCircular]), design("wide", [.accessoryRectangular]), design("both", [.accessoryCircular, .accessoryRectangular])]
    XCTAssertEqual(WatchDesignList.fitting(designs, family: .accessoryCircular).map(\.id), ["circle", "both"])
    XCTAssertEqual(WatchDesignList.fitting(designs, family: .accessoryRectangular).map(\.id), ["wide", "both"])
    XCTAssertTrue(WatchDesignList.fitting(designs, family: .accessoryCorner).isEmpty)
  }

  func testNothingPickedSuggestsTheFirstDesignOfTheFamily() {
    let designs = [design("circle", [.accessoryCircular]), design("wide", [.accessoryRectangular])]
    guard case .picked(let chosen) = WatchDesignList.resolve(read: read(designs), pickedId: nil, family: .accessoryRectangular) else {
      return XCTFail("expected the first design of the family")
    }
    XCTAssertEqual(chosen.id, "wide")
  }

  func testAPickDrawsOnlyInAFamilyItOffers() {
    let designs = [design("circle", [.accessoryCircular]), design("wide", [.accessoryRectangular])]
    XCTAssertEqual(WatchDesignList.resolve(read: read(designs), pickedId: "circle", family: .accessoryRectangular), .gone)
    guard case .picked(let chosen) = WatchDesignList.resolve(read: read(designs), pickedId: "circle", family: .accessoryCircular) else {
      return XCTFail("expected the pick")
    }
    XCTAssertEqual(chosen.id, "circle")
  }

  func testAMissingPickAsksToPickAgainAndNoDesignsAsksToCreate() {
    let designs = [design("circle", [.accessoryCircular])]
    let gone = WatchDesignList.resolve(read: read(designs), pickedId: "deleted", family: .accessoryCircular)
    XCTAssertEqual(gone, .gone)
    XCTAssertFalse(gone.asksToCreate)
    // Designs exist but none offers the family: pick (nothing to suggest), do not claim there are none.
    let none = WatchDesignList.resolve(read: read(designs), pickedId: nil, family: .accessoryInline)
    XCTAssertEqual(none, .notPicked)
    XCTAssertFalse(none.asksToCreate)
    XCTAssertTrue(WatchDesignList.resolve(read: read([]), pickedId: nil, family: .accessoryCircular).asksToCreate)
    XCTAssertTrue(WatchDesignList.resolve(read: nil, pickedId: nil, family: .accessoryCircular).asksToCreate)
  }

  func testAPrimaryActionDesignOpensItsDeviceAndEveryOtherOpensTheHome() {
    XCTAssertEqual(WatchDesignList.tapTarget(design("p", [.accessoryCircular], tap: .primaryAction, device: 42)), .device(42))
    XCTAssertEqual(WatchDesignList.tapTarget(design("n", [.accessoryCircular], tap: .primaryAction)), .home)
    XCTAssertEqual(WatchDesignList.tapTarget(design("o", [.accessoryCircular], tap: .openApp, device: 42)), .home)
    XCTAssertEqual(WatchDesignList.tapTarget(design("d", [.accessoryCircular], tap: .openDevice, device: 42)), .device(42))
    XCTAssertEqual(WatchDesignList.tapTarget(design("c", [.accessoryCircular], tap: .openCameraLive, device: 42)), .device(42))
    XCTAssertEqual(WatchDesignList.tapTarget(design("dn", [.accessoryCircular], tap: .openDevice)), .home)
  }

  func testOnlyTheRoundFamiliesAreCentred() {
    XCTAssertTrue(WatchDesignList.centred(.accessoryCircular))
    XCTAssertTrue(WatchDesignList.centred(.accessoryCorner))
    XCTAssertFalse(WatchDesignList.centred(.accessoryRectangular))
    XCTAssertFalse(WatchDesignList.centred(.accessoryInline))
  }

  func testTheListIsResentOnlyWhenItChangedAndTheFirstSendAlwaysGoes() {
    let a = [design("a", [.accessoryCircular])]
    XCTAssertTrue(WatchDesignList.changed(a, since: nil))
    XCTAssertTrue(WatchDesignList.changed([], since: nil))
    XCTAssertFalse(WatchDesignList.changed(a, since: a))
    XCTAssertTrue(WatchDesignList.changed(a + [design("b", [.accessoryInline])], since: a))
    XCTAssertTrue(WatchDesignList.changed([], since: a))
  }
}
