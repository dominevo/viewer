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

  @Test func theRowComesBackAsItWasWhenTheReviewPanelGoes() {
    var line = ControlsRowVisibility()
    line.holds(chipCount: 0, message: "Controls unavailable")
    #expect(!line.isHidden)
    let closed = line.setSuppressed(true)
    #expect(closed)
    #expect(line.isHidden)
    let again = line.setSuppressed(true)
    #expect(!again, "no change, nothing to lay out again")
    let opened = line.setSuppressed(false)
    #expect(opened)
    #expect(!line.isHidden, "the line alone is a row too")

    var cells = ControlsRowVisibility()
    cells.setSuppressed(true)
    cells.holds(chipCount: 2, message: nil)
    #expect(cells.isHidden, "a list that arrives under the review panel waits for it")
    cells.setSuppressed(false)
    #expect(!cells.isHidden)

    var empty = ControlsRowVisibility()
    empty.setSuppressed(true)
    empty.setSuppressed(false)
    #expect(empty.isHidden, "nothing was ever there")
  }

  @Test func aLineKeepsTheMarginUnderItAloneOrUnderCells() {
    #expect(ControlGrid.messageHeight(shown: false, hasCells: true) == 0)
    #expect(ControlGrid.messageHeight(shown: true, hasCells: true) == 4 + 18, "under the cells' own margin, moved below the line")
    #expect(ControlGrid.messageHeight(shown: true, hasCells: false) == 4 + 18 + 6)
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

struct OpenDestinationTests {
  private func payload(_ extra: [String: Any]) throws -> PushPayload {
    try PushPayload.parse(userInfo: ["tit": "T"].merging(extra) { $1 }) { _ in Data() }
  }

  private let tap: [String: Any] = ["type": "navigate", "value": "https://viewer.example.com/camera/7"]

  @Test func bothVariantsAreReadAndAnythingElseIsAbsent() {
    #expect(OpenAppButton.destination(inPayload: ["app": "viewer", "target": "camera:101@1766400000000", "icon": "camera"])
      == .landing(app: "viewer", target: "camera:101@1766400000000"))
    #expect(OpenAppButton.destination(inPayload: ["url": "https://example.com/x"]) == .url("https://example.com/x"))
    #expect(OpenAppButton.destination(inPayload: nil) == nil)
    #expect(OpenAppButton.destination(inPayload: ["app": "viewer"]) == nil)
    #expect(OpenAppButton.destination(inPayload: ["target": "camera:1"]) == nil)
    #expect(OpenAppButton.destination(inPayload: ["url": 7]) == nil)
  }

  @Test func anAppOpensTheShellLandingLinkWithTheTargetEncoded() {
    let link = OpenAppButton.link(for: .landing(app: "viewer", target: "camera:101@1766400000000"), hub: nil, scheme: "dominevo")
    #expect(link == "dominevo://landing/viewer?t=camera%3A101@1766400000000")
    #expect(OpenAppButton.link(for: .landing(app: "notifications", target: "delivery:abc"), hub: nil, scheme: "") == "dominevo://landing/notifications?t=delivery%3Aabc")
  }

  @Test func theHubTravelsWithALandingSoANonActiveHubStillOffersTheSwitch() {
    let link = OpenAppButton.link(for: .landing(app: "viewer", target: "camera:101"), hub: "https://hub.example.com", scheme: "dominevo")
    #expect(link == "dominevo://landing/viewer?t=camera%3A101&hub=https%3A%2F%2Fhub.example.com")
  }

  @Test func aUrlIsHandedOverAsItIs() {
    #expect(OpenAppButton.link(for: .url("https://example.com/x?hub=https%3A%2F%2Fhub.example.com"), hub: "https://other.example.com", scheme: "dominevo")
      == "https://example.com/x?hub=https%3A%2F%2Fhub.example.com")
  }

  @Test func aLandingThatCannotBeBuiltIsNoLink() {
    #expect(OpenAppButton.link(for: .landing(app: "a/b", target: "camera:1"), hub: nil, scheme: "dominevo") == nil)
    #expect(OpenAppButton.link(for: .landing(app: "viewer", target: "nokind"), hub: nil, scheme: "dominevo") == nil)
    #expect(OpenAppButton.link(for: .landing(app: "..", target: "camera:1"), hub: nil, scheme: "dominevo") == nil)
    // The app refuses any ".." in a link, so such an id must fall back to `tap` here instead of dying there.
    #expect(OpenAppButton.link(for: .landing(app: "a..b", target: "camera:1"), hub: nil, scheme: "dominevo") == nil)
  }

  @Test func openIsTheDefaultActionAndTapIsTheFallback() throws {
    let open: [String: Any] = ["app": "viewer", "target": "camera:101"]
    #expect(try payload(["open": open, "tap": tap]).tapDestination(scheme: "dominevo") == "dominevo://landing/viewer?t=camera%3A101")
    #expect(try payload(["open": ["url": "https://example.com/x"], "tap": tap]).tapDestination(scheme: "dominevo") == "https://example.com/x")
    #expect(try payload(["tap": tap]).tapDestination(scheme: "dominevo") == "https://viewer.example.com/camera/7")
    #expect(try payload(["open": 5, "tap": tap]).tapDestination(scheme: "dominevo") == "https://viewer.example.com/camera/7")
    #expect(try payload(["open": ["app": "viewer", "target": "nokind"], "tap": tap]).tapDestination(scheme: "dominevo") == "https://viewer.example.com/camera/7")
    #expect(try payload([:]).tapDestination(scheme: "dominevo") == nil)
  }

  @Test func anOpenUrlTheAppWouldIgnoreGivesWayToTap() throws {
    let fallback = "https://viewer.example.com/camera/7"
    for url in ["/camera/7", "camera/7", "mailto:someone@example.com", "ftp://example.com/x", "://x", "1x://y", "javascript://x"] {
      #expect(try payload(["open": ["url": url], "tap": tap]).tapDestination(scheme: "dominevo") == fallback, "\(url)")
      #expect(try payload(["open": ["url": url]]).tapDestination(scheme: "dominevo") == nil, "\(url)")
    }
    for url in ["https://example.com/x", "http://example.com/x", "dominevo://camera/7", "dominevo.dev://camera/7", "DOMINEVO://camera/7"] {
      #expect(try payload(["open": ["url": url], "tap": tap]).tapDestination(scheme: "dominevo") == url, "\(url)")
    }
    #expect(OpenAppButton.isRoutable("other://camera/7", scheme: "other"), "the build's own scheme")
    #expect(!OpenAppButton.isRoutable("other://camera/7", scheme: ""))
  }

  @Test func theLandingCarriesTheHubTheSealedPayloadNames() throws {
    let parsed = try payload(["open": ["app": "viewer", "target": "camera:101"], "h": "https://hub.example.com"])
    #expect(parsed.tapDestination(scheme: "dominevo") == "dominevo://landing/viewer?t=camera%3A101&hub=https%3A%2F%2Fhub.example.com")
  }
}
