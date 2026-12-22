import Foundation
import Testing

@testable import PushKitCore

struct OpenAppButtonTests {
  private let catalog: Set<String> = ["door-closed", "external-link", "circle"]

  @Test func aKnownKeyIsReadFromEitherVariant() {
    #expect(OpenAppButton.icon(inPayload: ["app": "calendar", "target": "calendar:2026-12-22", "icon": "door-closed"]) == "door-closed")
    #expect(OpenAppButton.icon(inPayload: ["url": "https://example.test/x", "icon": "door-closed"]) == "door-closed")
  }

  @Test func absentOrIconlessNamesNothing() {
    #expect(OpenAppButton.icon(inPayload: nil) == nil)
    #expect(OpenAppButton.icon(inPayload: ["app": "viewer", "target": "viewer:x"]) == nil)
    #expect(OpenAppButton.icon(inPayload: ["url": "https://example.test/x"]) == nil)
  }

  @Test func malformedCountsAsAbsent() {
    let malformed: [Any] = [
      "door-closed", [1, 2], ["icon": "door-closed"], ["app": "viewer", "icon": "door-closed"],
      ["target": "viewer:x", "icon": "door-closed"], ["url": 7, "icon": "door-closed"], ["url": "", "icon": "door-closed"],
      ["url": "https://example.test/x", "icon": 7], ["url": "https://example.test/x", "icon": ""],
    ]
    for raw in malformed { #expect(OpenAppButton.icon(inPayload: raw) == nil) }
  }

  @Test func theHeaderDrawsTheHandedOverKeyOrTheNeutralIcon() {
    #expect(OpenAppButton.icon(fromUserInfo: [PushKitUserInfo.openIcon: "door-closed"], exists: catalog.contains) == "door-closed")
    #expect(OpenAppButton.icon(fromUserInfo: [:], exists: catalog.contains) == ControlIcon.openAppKey)
    #expect(OpenAppButton.icon(fromUserInfo: [PushKitUserInfo.openIcon: "from-the-future"], exists: catalog.contains) == ControlIcon.openAppKey)
    #expect(OpenAppButton.icon(fromUserInfo: [PushKitUserInfo.openIcon: 7], exists: catalog.contains) == ControlIcon.openAppKey)
  }
}

struct ControlsMessageTests {
  @Test func degradedShowsTheSteadyLineInBothLanguages() {
    #expect(ControlsMessage.text(flash: nil, degraded: true, preferredLanguages: ["en"]) == "Controls unavailable")
    #expect(ControlsMessage.text(flash: nil, degraded: true, preferredLanguages: ["it-IT"]) == "Comandi non disponibili")
    #expect(ControlsMessage.text(flash: nil, degraded: false) == nil)
  }

  @Test func aFlashOverridesTheSteadyLineAndThenItIsBack() {
    #expect(ControlsMessage.text(flash: "Nope", degraded: true) == "Nope")
    #expect(ControlsMessage.text(flash: nil, degraded: true, preferredLanguages: ["en"]) == "Controls unavailable")
  }

  @Test func theRowStaysWhenOnlyTheLineIsLeft() {
    #expect(ControlsMessage.rowHidden(chipCount: 0, message: nil))
    #expect(!ControlsMessage.rowHidden(chipCount: 0, message: "x"))
    #expect(!ControlsMessage.rowHidden(chipCount: 2, message: nil))
  }

  @Test func aLoneLineKeepsThePaddingAndALineUnderCellsDoesNot() {
    #expect(ControlGrid.messageHeight(shown: false, hasCells: true) == 0)
    #expect(ControlGrid.messageHeight(shown: true, hasCells: true) == 18)
    #expect(ControlGrid.messageHeight(shown: true, hasCells: false) == 26)
  }
}

struct OpenAppPayloadTests {
  private func parse(_ extra: [String: Any]) throws -> PushPayload {
    try PushPayload.parse(userInfo: ["tit": "T"].merging(extra) { $1 }) { _ in Data() }
  }

  @Test func theSealedOpenObjectReachesThePayload() throws {
    #expect(try parse(["open": ["app": "media", "target": "media:1", "icon": "door-closed"]]).openIcon == "door-closed")
    #expect(try parse(["open": ["url": "https://example.test/x", "icon": "door-closed"]]).openIcon == "door-closed")
  }

  @Test func absentOrMalformedLeavesTheTapAloneAndNamesNoIcon() throws {
    #expect(try parse([:]).openIcon == nil)
    #expect(try parse(["open": "x"]).openIcon == nil)
    let kept = try parse(["open": 5, "tap": ["type": "navigate", "value": "https://example.test/y"]])
    #expect(kept.openIcon == nil)
    #expect(kept.tapAction?.type == .navigate)
  }
}
