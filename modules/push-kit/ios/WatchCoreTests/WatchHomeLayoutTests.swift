import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchHomeLayoutTests: XCTestCase {
  private func cameraTile(id: Int, name: String, kind: String = "camera") -> WatchTile {
    WatchTile(
      ref: .device(id), authority: id, kind: kind, name: name, stateText: "", value: nil, tone: .muted, guarded: false,
      primary: nil, primaryGated: false)
  }

  // MARK: names

  func testNamesAbsentMeansNoOverrides() {
    XCTAssertEqual(WatchCameraNames.decode(["kind": "watch-favourites", "ids": [1]]), [:])
    XCTAssertEqual(WatchCameraNames.decode(["names": "nope"]), [:])
  }

  func testNamesDecodeKeepsValidEntriesAndIgnoresMalformedOnes() {
    let body: [String: Any] = [
      "names": ["12": "Porch", "x": "Bad key", "-3": "Negative", "7": 5, "8": "   ", "9": "  Garage  "] as [String: Any]
    ]
    XCTAssertEqual(WatchCameraNames.decode(body), [12: "Porch", 9: "Garage"])
  }

  func testDisplayOverridesOnlyCameras() {
    let names = [4: "Porch", 5: "Lamp name"]
    XCTAssertEqual(WatchCameraNames.display(cameraTile(id: 4, name: "Cam 4"), names: names), "Porch")
    XCTAssertEqual(WatchCameraNames.display(cameraTile(id: 3, name: "Cam 3"), names: names), "Cam 3")
    XCTAssertEqual(WatchCameraNames.display(cameraTile(id: 5, name: "Lamp", kind: "light"), names: names), "Lamp")
    XCTAssertEqual(WatchCameraNames.display(deviceId: 4, fallback: "Cam 4", names: names), "Porch")
    XCTAssertEqual(WatchCameraNames.display(deviceId: 9, fallback: "Cam 9", names: names), "Cam 9")
  }

  func testSnapshotCarriesNamesAndStatePersistsThem() throws {
    let body: [String: Any] = ["kind": "watch-favourites", "ids": [1], "names": ["1": "Porch"]]
    let snapshot = try XCTUnwrap(WatchFavourites.decode(body))
    XCTAssertEqual(snapshot.names, [1: "Porch"])
    var state = WatchFavouritesState()
    state.receive(snapshot, now: 10)
    let round = try JSONDecoder().decode(WatchFavouritesState.self, from: JSONEncoder().encode(state))
    XCTAssertEqual(round.names, [1: "Porch"])
    // A newer list without the map clears the overrides (the phone renamed the camera back).
    state.receive(WatchFavouritesSnapshot(ids: [1], applied: []), now: 11)
    XCTAssertEqual(state.names, [:])
  }

  func testStateStoredBeforeNamesStillDecodes() throws {
    let old = Data(#"{"ids":[1,2],"received":true,"pending":[],"hub":"h"}"#.utf8)
    let state = try JSONDecoder().decode(WatchFavouritesState.self, from: old)
    XCTAssertEqual(state.ids, [1, 2])
    XCTAssertEqual(state.names, [:])
  }

  // MARK: filter

  func testFilterFallsBackWhenKindLeft() {
    XCTAssertEqual(WatchDeviceFilter.effective(selected: "light", present: ["light", "lock"]), "light")
    XCTAssertNil(WatchDeviceFilter.effective(selected: "fan", present: ["light", "lock"]))
    XCTAssertNil(WatchDeviceFilter.effective(selected: nil, present: ["light"]))
  }

  func testFilterPickingTogglesAndIsOfferedOnlyWithChoice() {
    XCTAssertEqual(WatchDeviceFilter.picking("light", selected: nil), "light")
    XCTAssertEqual(WatchDeviceFilter.picking("lock", selected: "light"), "lock")
    XCTAssertNil(WatchDeviceFilter.picking("light", selected: "light"))
    XCTAssertFalse(WatchDeviceFilter.offered(present: ["light"]))
    XCTAssertTrue(WatchDeviceFilter.offered(present: ["light", "lock"]))
  }

  // MARK: pan

  func testPanIsZeroAtOrBelowOneX() {
    XCTAssertEqual(WatchPan(x: 30, y: -20).clamped(zoom: 1, width: 100, height: 80), .zero)
    XCTAssertEqual(WatchPan(x: 30, y: -20).clamped(zoom: 0.9, width: 100, height: 80), .zero)
  }

  func testPanClampsToTheZoomedPictureBounds() {
    // Overflow per side = size * (zoom - 1) / 2: zoom 2 on 100x80 gives 50 and 40.
    XCTAssertEqual(WatchPan(x: 500, y: -500).clamped(zoom: 2, width: 100, height: 80), WatchPan(x: 50, y: -40))
    XCTAssertEqual(WatchPan(x: 20, y: -10).clamped(zoom: 2, width: 100, height: 80), WatchPan(x: 20, y: -10))
    XCTAssertEqual(WatchPan(x: 500, y: 0).clamped(zoom: 3, width: 100, height: 80), WatchPan(x: 100, y: 0))
  }

  func testDragAddsToTheStartAndClamps() {
    let start = WatchPan(x: 40, y: 0)
    let moved = WatchPan.dragged(from: start, translation: (x: 30, y: 10), zoom: 2, width: 100, height: 80)
    XCTAssertEqual(moved, WatchPan(x: 50, y: 10))
  }

  func testShrinkingZoomPullsAnOldPanBackInside() {
    XCTAssertEqual(WatchPan(x: 100, y: 0).clamped(zoom: 1.5, width: 100, height: 80), WatchPan(x: 25, y: 0))
  }

  // MARK: camera order

  func testOrderAbsentOrMalformedMeansNoArrangement() {
    XCTAssertEqual(WatchCameraOrder.decode(["kind": "watch-favourites"]), [])
    XCTAssertEqual(WatchCameraOrder.decode(["order": "nope"]), [])
    XCTAssertEqual(WatchCameraOrder.decode(["order": [3, -1, "x", true, 1] as [Any]]), [3, 1])
  }

  func testNamedCamerasTakeTheOrderAndUnknownOnesFollowInHubOrder() {
    // 9 and 4 were never arranged: they keep the hub's relative order, after every named one. 99 is gone: no hole.
    XCTAssertEqual(WatchCameraOrder.apply([4, 1, 9, 3, 2], order: [3, 99, 2, 1]), [3, 2, 1, 4, 9])
  }

  func testEmptyOrderKeepsTheHubOrderAndAnOrderNeverHidesACamera() {
    XCTAssertEqual(WatchCameraOrder.apply([5, 2, 8], order: []), [5, 2, 8])
    XCTAssertEqual(Set(WatchCameraOrder.apply([5, 2, 8], order: [8])), [5, 2, 8])
    XCTAssertEqual(WatchCameraOrder.apply([5, 2, 8], order: [2, 2, 8]), [2, 8, 5])
  }

  func testTheListMessageCarriesTheOrderAndAnOlderStateDecodesWithNone() throws {
    let body: [String: Any] = ["kind": "watch-favourites", "ids": [1], "order": [7, 3]]
    XCTAssertEqual(WatchFavourites.decode(body)?.order, [7, 3])
    var state = WatchFavouritesState()
    state.receive(WatchFavouritesSnapshot(ids: [1], applied: [], order: [7, 3]), now: 1)
    let stored = try JSONEncoder().encode(state)
    XCTAssertEqual(try JSONDecoder().decode(WatchFavouritesState.self, from: stored).order, [7, 3])
    let legacy = #"{"ids":[1],"received":true,"pending":[],"hub":"A"}"#.data(using: .utf8)!
    XCTAssertEqual(try JSONDecoder().decode(WatchFavouritesState.self, from: legacy).order, [])
  }

  // MARK: sections

  func testGridHoldsFourSectionsAndSettingsIsSeparate() {
    XCTAssertEqual(WatchHomeSection.gridSections, [.favourites, .cameras, .rooms, .devices])
    XCTAssertFalse(WatchHomeSection.gridSections.contains(.settings))
    XCTAssertEqual(Set(WatchHomeSection.allCases.map(\.symbol)).count, 5)
  }

  func testSelectionNarrowsByTypeAndRoomAndStaleOnesFallBack() {
    let tiles = [cameraTile(id: 1, name: "A", kind: "light"), cameraTile(id: 2, name: "B", kind: "lock"), cameraTile(id: 3, name: "C", kind: "light")]
    let rooms = [WatchRoom(id: "r1", name: "Living", deviceIds: [1, 2])]
    XCTAssertEqual(WatchDeviceSelection.none.apply(tiles, rooms: rooms).map(\.name), ["A", "B", "C"])
    XCTAssertFalse(WatchDeviceSelection.none.isActive)

    let light = WatchDeviceSelection.none.pickingKind("light")
    XCTAssertEqual(light.apply(tiles, rooms: rooms).map(\.name), ["A", "C"])
    let both = light.pickingRoom("r1")
    XCTAssertTrue(both.isActive)
    XCTAssertEqual(both.apply(tiles, rooms: rooms).map(\.name), ["A"])
    XCTAssertEqual(both.pickingRoom("r1"), light, "picking the room again clears it, the type stays")
    XCTAssertEqual(both.pickingKind("light").roomID, "r1")

    let stale = WatchDeviceSelection(kind: "fan", roomID: "gone")
    XCTAssertEqual(stale.effective(presentKinds: ["light", "lock"], rooms: rooms), .none)
    XCTAssertEqual(both.effective(presentKinds: ["light", "lock"], rooms: rooms), both)
  }

  func testRowIconRoleFollowsTheCategoryAndALocksTone() {
    func tile(_ kind: String, _ tone: WatchTileTone) -> WatchTile {
      WatchTile(
        ref: .device(1), authority: 1, kind: kind, name: "n", stateText: "", value: nil, tone: tone, guarded: false,
        primary: nil, primaryGated: false)
    }
    XCTAssertEqual(WatchTilePalette.role(of: tile("light", .primary)), .warning)
    XCTAssertEqual(WatchTilePalette.role(of: tile("lock", .success)), .success)
    XCTAssertEqual(WatchTilePalette.role(of: tile("lock", .warning)), .danger)
    XCTAssertEqual(WatchTilePalette.role(of: tile("cover", .danger)), .danger)
    XCTAssertEqual(WatchTilePalette.role(of: tile("switch", .muted)), .info)
    XCTAssertEqual(WatchTilePalette.role(of: tile("camera", .muted)), .live)
    XCTAssertEqual(WatchTilePalette.role(of: tile("climate", .info)), .primary)
  }

  func testEverySectionBlockButSettingsHasAColour() {
    XCTAssertEqual(WatchHomeSection.gridSections.compactMap(\.role), [.favourite, .live, .warning, .success])
    XCTAssertNil(WatchHomeSection.settings.role)
  }

  func testSheetIsOfferedForAKindChoiceOrAnyRoom() {
    XCTAssertFalse(WatchDeviceSelection.offered(presentKinds: ["light"], rooms: []))
    XCTAssertTrue(WatchDeviceSelection.offered(presentKinds: ["light", "lock"], rooms: []))
    XCTAssertTrue(WatchDeviceSelection.offered(presentKinds: ["light"], rooms: [WatchRoom(id: "r", name: "R", deviceIds: [])]))
  }
}
