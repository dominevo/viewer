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

  func testAWatchDesignIsNeverDrawnOnThePhone() {
    // Its pick stays in the configuration even when the phone's list leaves it out.
    XCTAssertEqual(WidgetDesignSlot.resolve(read: read(), pickedId: "watch-round", family: .accessoryCircular), .otherSlot)
  }

  // MARK: The picks of one widget

  private func drawn(_ picks: WidgetDesignPicks, _ family: WidgetSizeClass) -> String? {
    guard case .picked(let design) = WidgetDesignSlot.resolve(read: read(), picks: picks, family: family) else { return nil }
    return design.id
  }

  func testTheFamilysOwnPickWinsOverTheOneAWidgetWasPlacedWith() {
    XCTAssertEqual(drawn(WidgetDesignPicks(placed: "home-all", small: "home-small"), .small), "home-small")
    XCTAssertEqual(drawn(WidgetDesignPicks(placed: "home-all"), .small), "home-all", "a widget placed before the lists")
  }

  func testAResizedWidgetKeepsItsDesignWhenTheDesignOffersTheNewSize() {
    let picks = WidgetDesignPicks(placed: nil, small: "home-all")
    for family in [WidgetSizeClass.small, .medium, .large] { XCTAssertEqual(drawn(picks, family), "home-all", "\(family)") }
    XCTAssertEqual(drawn(WidgetDesignPicks(placed: nil, large: "home-all"), .small), "home-all")
    // The one it was placed with does not offer the size: the search goes on.
    XCTAssertEqual(drawn(WidgetDesignPicks(placed: "home-small", large: "home-all"), .medium), "home-all")
    // Both offer it: the one picked in a list, which came after the one it was placed with.
    XCTAssertEqual(drawn(WidgetDesignPicks(placed: "home-all", large: "home-small"), .small), "home-small")
    // The newer one does not offer the size: the one it was placed with.
    XCTAssertEqual(drawn(WidgetDesignPicks(placed: "home-all", small: "home-small"), .large), "home-all")
  }

  func testAResizedWidgetWhoseDesignDoesNotOfferTheNewSizeAsksForOne() {
    let pick = WidgetDesignSlot.resolve(read: read(), picks: WidgetDesignPicks(placed: nil, small: "home-small"), family: .large)
    XCTAssertEqual(pick, .otherSlot)
    XCTAssertFalse(pick.asksToCreate, "the words are Choose a widget")
    XCTAssertEqual(WidgetDesignSlot.resolve(read: read(), picks: WidgetDesignPicks(placed: nil), family: .large), .notPicked)
  }

  func testADeletedPickAsksForAnotherAndNeverBringsTheOldOneBack() {
    let replaced = WidgetDesignPicks(placed: "home-all", small: "deleted")
    XCTAssertEqual(WidgetDesignSlot.resolve(read: read(), picks: replaced, family: .small), .gone)
    XCTAssertEqual(WidgetDesignSlot.resolve(read: read(), picks: WidgetDesignPicks(placed: "deleted"), family: .small), .gone)
    // A pick deleted in another family's list is only skipped.
    XCTAssertEqual(drawn(WidgetDesignPicks(placed: "deleted", small: "home-all"), .medium), "home-all")
  }

  func testEachPickIsTheOneOfItsFamily() {
    let picks = WidgetDesignPicks(
      placed: "p", small: "s", medium: "m", large: "l", circular: "c", rectangular: "r", inline: "i", corner: "o")
    let own = [WidgetSizeClass.small, .medium, .large, .accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner]
      .map { picks.own($0) }
    XCTAssertEqual(own, ["s", "m", "l", "c", "r", "i", "o"])
  }
}

/// The two intents are compiled only by the extensions. These read their source: every family has one parameter, whose list, editor row
/// and pick are of that same family.
final class WidgetDesignIntentTests: XCTestCase {
  private let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()

  private func source(_ path: String) throws -> String {
    try String(contentsOf: root.appendingPathComponent(path), encoding: .utf8)
  }

  private func check(_ path: String, query: String, families: [(parameter: String, slot: WidgetSizeClass, widgetFamily: String)]) throws {
    let text = try source(path)
    for (parameter, slot, widgetFamily) in families {
      let list = "Design\(parameter.capitalized)Query"
      XCTAssertTrue(text.contains("@Parameter(title: \"Design\", query: \(query)\(list)()) var \(parameter): "), "\(path) \(parameter) list")
      XCTAssertTrue(
        text.contains("struct \(query)\(list): \(query)DesignSlotQuery {\n  static let slot = WidgetSizeClass.\(slot.rawValue)\n}"),
        "\(path) \(parameter) slot")
      XCTAssertTrue(text.contains("Case(.\(widgetFamily)) { Summary { \\.$\(parameter) } }"), "\(path) \(parameter) editor")
      XCTAssertTrue(text.contains("\(parameter): \(parameter)?.id"), "\(path) \(parameter) pick")
    }
    let lists = text.components(separatedBy: "@Parameter(title: \"Design\", query: ").count - 1
    XCTAssertEqual(lists, families.count, "no list without a family")
    // What a widget already placed holds: the parameter keeps its name and its type.
    XCTAssertTrue(text.contains("@Parameter(title: \"Design\") var design: \(query)DesignEntity?"))
    XCTAssertTrue(text.contains("placed: design?.id"))
    XCTAssertTrue(text.contains("picks: configuration.picks, family: sizeClass"))
    // A deleted design stays named by the configuration; left out, the system would empty the parameter.
    XCTAssertTrue(text.contains("?? \(query)DesignEntity(missing: id)"))
  }

  func testThePhonesIntentMapsEachFamilyToItsOwnList() throws {
    try check(
      "Widgets/DominevoDesignWidget.swift", query: "",
      families: [
        ("small", .small, "systemSmall"), ("medium", .medium, "systemMedium"), ("large", .large, "systemLarge"),
        ("circular", .accessoryCircular, "accessoryCircular"), ("rectangular", .accessoryRectangular, "accessoryRectangular"),
        ("inline", .accessoryInline, "accessoryInline"),
      ])
    XCTAssertFalse(try source("Widgets/DominevoDesignWidget.swift").contains("func recommendations()"), "it offers every design, of any size")
  }

  func testTheWatchsIntentMapsEachFamilyToItsOwnList() throws {
    try check(
      "WatchWidgets/DesignComplication.swift", query: "Watch",
      families: [
        ("circular", .accessoryCircular, "accessoryCircular"), ("rectangular", .accessoryRectangular, "accessoryRectangular"),
        ("inline", .accessoryInline, "accessoryInline"), ("corner", .accessoryCorner, "accessoryCorner"),
      ])
  }
}
