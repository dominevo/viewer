import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchDesignListTests: XCTestCase {
  private func design(
    _ id: String, _ families: [WidgetSizeClass], tap: WidgetTap = .openApp, device: Int = 0, place: WidgetPlace = .watch,
    tree: WidgetNode = .spacer
  ) -> WidgetDesign {
    var sizes: [WidgetSizeClass: WidgetNode] = [:]
    for family in families { sizes[family] = tree }
    return WidgetDesign(
      id: id, name: "Design \(id)", families: families, sources: device > 0 ? [WidgetSource(deviceId: device)] : [], sizes: sizes,
      place: place, tap: tap)
  }

  private func gauge(_ style: WidgetGaugeStyle) -> WidgetNode {
    .gauge(bind: "main", style: style, size: .m, ink: .accent, center: .value(bind: "main", unit: nil, size: .s, weight: .semibold, ink: .foreground))
  }

  private let sparkline = WidgetNode.sparkline(bind: "main", ink: .accent, size: .m, style: .area)
  private let toggle = WidgetNode.button(
    action: .deviceRun, bind: "main.command", child: .icon(key: "power", bind: nil, size: .m, ink: .accent))

  func testARoundFaceAdmitsOnlyASimpleValueARingOrAToggle() {
    let value = WidgetNode.stack(
      axis: .column, space: .none, align: .center, box: WidgetBox(),
      children: [.value(bind: "main", unit: nil, size: .l, weight: .semibold, ink: .foreground)])
    for family in [WidgetSizeClass.accessoryCircular, .accessoryCorner] {
      for tree in [value, gauge(.ring), gauge(.full), toggle] {
        XCTAssertTrue(WatchDesignList.fits(design("ok", [family], tree: tree), family: family), "\(family) \(tree)")
      }
      for tree in [gauge(.bar), gauge(.zones), sparkline] {
        XCTAssertFalse(WatchDesignList.fits(design("no", [family], tree: tree), family: family), "\(family) \(tree)")
      }
    }
  }

  func testTheWideFamiliesKeepEveryVariant() {
    for tree in [gauge(.bar), gauge(.zones), gauge(.ring), sparkline] {
      XCTAssertTrue(WatchDesignList.fits(design("wide", [.accessoryRectangular, .accessoryInline], tree: tree), family: .accessoryRectangular))
    }
  }

  func testACornerThatReadsTheCircularTreeIsJudgedOnThatTree() {
    var sizes: [WidgetSizeClass: WidgetNode] = [.accessoryCircular: sparkline]
    let wide = WidgetDesign(id: "c", name: "C", families: [.accessoryCorner], sources: [], sizes: sizes, place: .watch)
    XCTAssertFalse(WatchDesignList.fits(wide, family: .accessoryCorner))
    sizes = [.accessoryCircular: gauge(.full)]
    let ring = WidgetDesign(id: "c", name: "C", families: [.accessoryCorner], sources: [], sizes: sizes, place: .watch)
    XCTAssertTrue(WatchDesignList.fits(ring, family: .accessoryCorner))
  }

  func testASystemWidgetHasAFaceForEveryFamilyItIsMadeFor() {
    let source = WidgetSource(key: "main", kind: .system, view: "cluster")
    for family in [WidgetSizeClass.accessoryCircular, .accessoryCorner, .accessoryRectangular, .accessoryInline] {
      let system = WidgetDesign(id: "s", name: "S", families: [family], sources: [source], sizes: [:], place: .watch)
      XCTAssertTrue(WatchDesignList.fits(system, family: family), "\(family)")
      XCTAssertEqual(WatchDesignSync.forWatch(WidgetDesignList(designs: [system])), [system])
    }
  }

  func testOnlyAWatchDesignFits() {
    XCTAssertFalse(WatchDesignList.fits(design("lock", [.accessoryCircular], place: .lock), family: .accessoryCircular))
    XCTAssertFalse(WatchDesignList.fits(design("home", [.accessoryCircular], place: .home), family: .accessoryCircular))
  }

  private func read(_ designs: [WidgetDesign]) -> WidgetDesignRead {
    designs.isEmpty ? .empty(WidgetDesignList(designs: [])) : .designs(WidgetDesignList(designs: designs))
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

  func testAReplacedPickThatWasDeletedNeverBringsBackAnotherDesign() {
    let designs = [design("circle", [.accessoryCircular])]
    let deleted = WidgetDesignPicks(placed: "circle", circular: "deleted")
    XCTAssertEqual(WatchDesignList.resolve(read: read(designs), picks: deleted, family: .accessoryCircular), .gone)
    guard case .picked(let placed) = WatchDesignList.resolve(
      read: read(designs), picks: WidgetDesignPicks(placed: "circle"), family: .accessoryCircular)
    else { return XCTFail("a complication placed before the lists keeps drawing") }
    XCTAssertEqual(placed.id, "circle")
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

  func testTheGalleryLeavesThePickToTheEditorWhereTheWatchHasOne() {
    // The gallery is never told the slot; the editor's list is of one slot.
    let designs = [design("circle", [.accessoryCircular]), design("lock", [.accessoryCircular], place: .lock)]
    XCTAssertEqual(WatchDesignList.recommended(designs, editable: true), [])
    XCTAssertEqual(WatchDesignList.recommended(designs, editable: false).map(\.id), ["circle"])
  }
}
