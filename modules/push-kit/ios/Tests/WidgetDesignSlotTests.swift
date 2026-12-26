import XCTest

@testable import PushKitCore

/// Which designs a slot of the phone takes (planning#1653): the ones that list its family, in the picker and when it draws.
final class WidgetDesignSlotTests: XCTestCase {
  private func design(_ id: String, _ families: [WidgetSizeClass], place: WidgetPlace, trees: [WidgetSizeClass]? = nil) -> WidgetDesign {
    WidgetDesign(
      id: id, name: id, families: families, sources: [], sizes: Dictionary((trees ?? families).map { ($0, .spacer) }) { first, _ in first },
      place: place)
  }

  private var designs: [WidgetDesign] {
    [
      design("home-small", [.small], place: .home),
      design("home-all", [.small, .medium, .large], place: .home),
      // A round design keeps a rectangle drawing it does not offer.
      design("lock-round", [.accessoryCircular], place: .lock, trees: [.accessoryCircular, .accessoryRectangular]),
      design("lock-wide", [.accessoryRectangular], place: .lock),
      design("watch-round", [.accessoryCircular], place: .watch),
    ]
  }

  private func read() -> WidgetDesignRead { .designs(WidgetDesignList(designs: designs)) }

  func testAPickerListsOnlyTheDesignsOfItsSlot() {
    func ids(_ family: WidgetSizeClass) -> [String] { WidgetDesignSlot.offered(designs, family: family).map(\.id) }
    XCTAssertEqual(ids(.small), ["home-small", "home-all"])
    XCTAssertEqual(ids(.large), ["home-all"])
    XCTAssertEqual(ids(.accessoryCircular), ["lock-round"], "a watch design is not offered on the phone")
    XCTAssertEqual(ids(.accessoryRectangular), ["lock-wide"])
    XCTAssertEqual(ids(.accessoryInline), [])
  }

  func testADesignInASlotItDoesNotListAsksForAnother() {
    let misplaced = WidgetDesignSlot.resolve(read: read(), pickedId: "lock-round", family: .accessoryRectangular)
    XCTAssertEqual(misplaced, .otherSlot)
    XCTAssertFalse(misplaced.asksToCreate, "the words are Choose a widget")
    XCTAssertEqual(WidgetDesignSlot.resolve(read: read(), pickedId: "home-small", family: .large), .otherSlot)
  }

  func testAPlacedDesignKeepsDrawingInEverySlotItLists() {
    for (id, families) in [("home-all", [WidgetSizeClass.small, .medium, .large]), ("lock-round", [.accessoryCircular])] {
      for family in families {
        guard case .picked(let drawn) = WidgetDesignSlot.resolve(read: read(), pickedId: id, family: family) else { return XCTFail("\(id) \(family)") }
        XCTAssertEqual(drawn.id, id)
      }
    }
  }

  func testTheOtherReasonsStayWhatTheyWere() {
    XCTAssertEqual(WidgetDesignSlot.resolve(read: read(), pickedId: nil, family: .small), .notPicked)
    XCTAssertEqual(WidgetDesignSlot.resolve(read: read(), pickedId: "x", family: .small), .gone)
    XCTAssertEqual(WidgetDesignSlot.resolve(read: nil, pickedId: "x", family: .small), .noAppGroup)
  }

  func testTheSlotsOwnPickWinsOverTheOneAWidgetWasPlacedWith() {
    XCTAssertEqual(WidgetDesignSlot.pickedId(slot: "new", placed: "old"), "new")
    XCTAssertEqual(WidgetDesignSlot.pickedId(slot: nil, placed: "old"), "old")
    XCTAssertNil(WidgetDesignSlot.pickedId(slot: nil, placed: nil))
  }
}
