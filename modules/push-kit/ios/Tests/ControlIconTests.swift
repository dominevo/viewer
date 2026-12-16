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

  func testPicksRoundTripPerCameraAndDeviceAndReplaceWhole() throws {
    let defaults = try XCTUnwrap(UserDefaults(suiteName: "ControlIconTests.\(UUID().uuidString)"))
    let picks = ControlIconPicks(defaults: defaults, servicePrefix: "test")
    picks.replace(with: ["7": ["4": "door-closed", "5": ""], "8": ["4": "lightbulb"]])
    XCTAssertEqual(picks.pick(camera: 7, device: 4), "door-closed")
    XCTAssertNil(picks.pick(camera: 7, device: 5), "an empty key is no pick")
    XCTAssertEqual(picks.pick(camera: 8, device: 4), "lightbulb", "the same device id under another camera is its own pick")
    picks.replace(with: ["7": ["4": "play"]])
    XCTAssertEqual(picks.pick(camera: 7, device: 4), "play")
    XCTAssertNil(picks.pick(camera: 8, device: 4), "the snapshot is replaced whole")
  }
}
