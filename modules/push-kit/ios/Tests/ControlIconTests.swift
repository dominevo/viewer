import XCTest

@testable import PushKitCore

final class ControlIconTests: XCTestCase {
  private let catalog: Set<String> = ["door-closed", "lightbulb", "circle", "play"]

  func testTheHubKeyIsDrawnWhenTheCatalogHasIt() {
    XCTAssertEqual(ControlIcon.resolve(local: nil, hub: "lightbulb", exists: catalog.contains), .icon("lightbulb"))
  }

  func testThePhonesOwnPickBeatsTheHubKey() {
    XCTAssertEqual(ControlIcon.resolve(local: "door-closed", hub: "lightbulb", exists: catalog.contains), .icon("door-closed"))
  }

  func testAPickNobodyCanDrawFallsThroughToTheHubKey() {
    XCTAssertEqual(ControlIcon.resolve(local: "not-an-icon", hub: "lightbulb", exists: catalog.contains), .icon("lightbulb"))
  }

  func testAnUnknownKeyIsTheNeutralIconAndNamesWhatWasAsked() {
    XCTAssertEqual(ControlIcon.resolve(local: nil, hub: "from-the-future", exists: catalog.contains), .neutral(missing: "from-the-future"))
  }

  func testNoKeyAtAllIsNeutralWithNothingMissing() {
    XCTAssertEqual(ControlIcon.resolve(local: nil, hub: nil, exists: catalog.contains), .neutral(missing: nil))
    XCTAssertEqual(ControlIcon.resolve(local: "", hub: "", exists: catalog.contains), .neutral(missing: nil))
  }

  private let hubA = PushSlot.hub(key: "hub-a")
  private let hubB = PushSlot.hub(key: "hub-b")

  private func picksStore() throws -> ControlIconPicks {
    let defaults = try XCTUnwrap(UserDefaults(suiteName: "ControlIconTests.\(UUID().uuidString)"))
    return ControlIconPicks(defaults: defaults, servicePrefix: "test")
  }

  func testPicksRoundTripPerCameraAndDeviceAndReplaceTheHubsSliceWhole() throws {
    let picks = try picksStore()
    picks.replace(slot: hubA, with: ["7": ["4": "door-closed", "5": ""], "8": ["4": "lightbulb"]])
    XCTAssertEqual(picks.pick(slot: hubA, camera: 7, device: 4), "door-closed")
    XCTAssertNil(picks.pick(slot: hubA, camera: 7, device: 5), "an empty key is no pick")
    XCTAssertEqual(picks.pick(slot: hubA, camera: 8, device: 4), "lightbulb", "the same device id under another camera is its own pick")
    picks.replace(slot: hubA, with: ["7": ["4": "play"]])
    XCTAssertEqual(picks.pick(slot: hubA, camera: 7, device: 4), "play")
    XCTAssertNil(picks.pick(slot: hubA, camera: 8, device: 4), "the hub's slice is replaced whole")
  }

  func testTwoHubsWhoseCameraAndDeviceIdsCollideKeepTheirOwnPicks() throws {
    let picks = try picksStore()
    picks.replace(slot: hubA, with: ["7": ["4": "door-closed"]])
    picks.replace(slot: hubB, with: ["7": ["4": "lightbulb"]])
    XCTAssertEqual(picks.pick(slot: hubA, camera: 7, device: 4), "door-closed")
    XCTAssertEqual(picks.pick(slot: hubB, camera: 7, device: 4), "lightbulb")
    XCTAssertNil(picks.pick(slot: .legacy, camera: 7, device: 4), "a push from another slot reads none of them")
    picks.replace(slot: hubA, with: [:])
    XCTAssertNil(picks.pick(slot: hubA, camera: 7, device: 4))
    XCTAssertEqual(picks.pick(slot: hubB, camera: 7, device: 4), "lightbulb", "writing one hub never touches another")
  }

  func testAHubsPicksGoWithItsSlotAndSignOutDropsEveryHub() throws {
    let picks = try picksStore()
    picks.replace(slot: hubA, with: ["7": ["4": "door-closed"]])
    picks.replace(slot: hubB, with: ["7": ["4": "lightbulb"]])
    picks.clear(slot: hubA)
    XCTAssertNil(picks.pick(slot: hubA, camera: 7, device: 4))
    XCTAssertEqual(picks.pick(slot: hubB, camera: 7, device: 4), "lightbulb")
    picks.clearAll()
    XCTAssertNil(picks.pick(slot: hubB, camera: 7, device: 4))
  }
}
