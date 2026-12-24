import XCTest

@testable import PushKitCore

/// The two-state glyph rule the watch row and the phone's notification extension share (planning#1382).
final class GlyphRuleTests: XCTestCase {
  private func paint(
    _ state: String = "on", tone: GlyphTone = .warning, hasPrimary: Bool = true, icon: String = "lightbulb",
    guarded: Bool = false, busy: Bool = false, actionable: Bool = true
  ) -> GlyphPaint {
    GlyphRule.paint(
      state: state, tone: tone, hasPrimary: hasPrimary, icon: icon, guarded: guarded, busy: busy, actionable: actionable)
  }

  func testOnIsSolidInTheTone() {
    let on = paint()
    XCTAssertEqual(on.fill, .solid)
    XCTAssertEqual(on.tone, .warning)
    XCTAssertEqual(on.icon, "lightbulb")
    XCTAssertTrue(on.tappable)
    XCTAssertFalse(on.spinner)
  }

  func testOffIsAnOutlineInTheMutedInkWithTheBundlesOffVariant() {
    let off = paint("off", tone: .muted)
    XCTAssertEqual(off.fill, .outline)
    XCTAssertEqual(off.icon, "lightbulb-off")
    XCTAssertTrue(off.tappable)
    let colors = GlyphRule.colors(of: off, in: Palette.dark)
    XCTAssertNil(colors.background)
    XCTAssertEqual(colors.ring, Palette.dark.foregroundSubtle)
  }

  func testAnOffKeyWithNoOffSiblingKeepsItsIcon() {
    XCTAssertNil(CatalogIcons.offVariants["bell-ring"])
    XCTAssertEqual(paint("off", tone: .muted, icon: "bell-ring").icon, "bell-ring")
  }

  func testAnIdleMutedSensorKeepsItsBaseIconAndOnlyAToggleThatIsOffWearsTheOffVariant() {
    // `bell` has a `bell-off` sibling, so only the rule keeps the sensor on the base icon.
    XCTAssertEqual(CatalogIcons.offVariants["bell"], "bell-off")
    XCTAssertEqual(paint("idle", tone: .muted, hasPrimary: false, icon: "bell", actionable: false).icon, "bell")
    XCTAssertEqual(paint("off", tone: .muted, hasPrimary: false, icon: "bell", actionable: false).icon, "bell")
    // A muted device with a primary whose state is not "off" (idle, closed) is not an off toggle either.
    XCTAssertEqual(paint("idle", tone: .muted, icon: "bell").icon, "bell")
    XCTAssertEqual(paint("off", tone: .muted, icon: "lightbulb").icon, "lightbulb-off")
  }

  func testAnArmedControlIsAnAccentOutlineThatStaysAButton() {
    let armed = GlyphRule.paint(
      state: "locked", tone: .success, hasPrimary: true, icon: "lock", guarded: true, busy: false, actionable: true,
      armed: true)
    XCTAssertTrue(armed.armed)
    XCTAssertEqual(armed.fill, .outline)
    XCTAssertEqual(armed.tone, .primary)
    XCTAssertEqual(armed.badge, .lock)
    XCTAssertTrue(armed.tappable)
    XCTAssertFalse(paint().armed)
  }

  func testUnknownIsDashedMutedAndInert() {
    let unknown = paint("unknown", tone: .warning)
    XCTAssertEqual(unknown.fill, .dashed)
    XCTAssertEqual(unknown.tone, .muted)
    XCTAssertEqual(unknown.icon, "lightbulb")
    XCTAssertFalse(unknown.tappable)
  }

  func testOfflineIsAnOutlineWithTheWifiOffIconAndInert() {
    let offline = paint("offline", tone: .muted)
    XCTAssertEqual(offline.fill, .outline)
    XCTAssertEqual(offline.icon, GlyphRule.offlineIcon)
    XCTAssertFalse(offline.tappable)
  }

  func testADeviceWithNoPrimaryIsAnInertOutlineInItsOwnTone() {
    let sensor = paint("high", tone: .danger, hasPrimary: false, actionable: false)
    XCTAssertEqual(sensor.fill, .outline)
    XCTAssertEqual(sensor.tone, .danger)
    XCTAssertFalse(sensor.tappable)
    XCTAssertEqual(GlyphRule.colors(of: sensor, in: Palette.dark).ring, Palette.dark.danger)
  }

  func testBusySpinsAndTakesNoSecondTap() {
    let running = paint(busy: true)
    XCTAssertTrue(running.spinner)
    XCTAssertFalse(running.tappable)
  }

  func testAGuardedDeviceCarriesTheLockBadge() {
    XCTAssertEqual(paint(guarded: true).badge, .lock)
    XCTAssertNil(paint().badge)
  }

  func testACategoryRoleKeepsItsPairWhenItBecomesATone() {
    XCTAssertEqual(GlyphTone(role: .live), .info)
    XCTAssertEqual(GlyphTone(role: .favourite), .danger)
    XCTAssertEqual(GlyphTone(role: .warning), .warning)
  }
}

/// A control chip of the content extension, read into the rule: what the cell's glyph paints.
final class ControlChipPaintTests: XCTestCase {
  private func chip(family: String = "light", state: String?, verb: String? = "Toggle", icon: String = "lightbulb") -> ControlChip {
    ControlChip(
      key: "device:1", title: "Lamp", state: state, verb: verb, needsConfirm: false, guarded: family == "lock",
      target: verb == nil ? nil : .device(id: 1, control: "switch.toggle"), family: family, deviceID: 1, iconKey: icon,
      rawState: state)
  }

  private func paint(_ chip: ControlChip, busy: Bool = false, enabled: Bool = true) -> GlyphPaint {
    ControlChipPaint.paint(of: chip, icon: chip.iconKey ?? "circle", busy: busy, enabled: enabled)
  }

  func testEverythingOnOrOpenIsTheAccent() {
    for (family, state) in [("light", "on"), ("switch", "on"), ("fan", "on"), ("media", "on"), ("cover", "open"), ("garage", "open"), ("water-heater", "eco")] {
      let lit = paint(chip(family: family, state: state))
      XCTAssertEqual(lit.fill, .solid, family)
      XCTAssertEqual(lit.tone, .primary, family)
    }
  }

  func testAClimateChipPaintsItsMode() {
    for (state, tone) in [("heat", GlyphTone.heat), ("cool", .info), ("auto", .primary), ("dry", .primary)] {
      for family in ["climate", "water-heater"] {
        let running = paint(chip(family: family, state: state, icon: "thermometer"))
        XCTAssertEqual(running.fill, .solid, "\(family) \(state)")
        XCTAssertEqual(running.tone, tone, "\(family) \(state)")
      }
    }
    XCTAssertEqual(paint(chip(family: "climate", state: "off", icon: "thermometer")).tone, .muted)
  }

  func testAStateThatIsNotKnownStaysNeutral() {
    for family in ["light", "climate", "cover", "switch"] {
      XCTAssertEqual(paint(chip(family: family, state: nil)).tone, .muted, family)
      XCTAssertEqual(paint(chip(family: family, state: "unknown")).tone, .muted, family)
    }
  }

  func testALockKeepsItsVerdict() {
    XCTAssertEqual(paint(chip(family: "lock", state: "locked", icon: "lock")).tone, .success)
    XCTAssertEqual(paint(chip(family: "lock", state: "unlocked", icon: "lock")).tone, .danger)
    XCTAssertEqual(paint(chip(family: "alarm", state: "armed", icon: "shield")).tone, .success)
  }

  func testAnOnLightIsASolidAccentDiscWithTheBaseIcon() {
    let on = paint(chip(state: "on"))
    XCTAssertEqual(on.fill, .solid)
    XCTAssertEqual(on.tone, .primary)
    XCTAssertEqual(on.icon, "lightbulb")
    XCTAssertTrue(on.tappable)
  }

  func testAnOffLightIsAnOutlineWithTheOffVariant() {
    let off = paint(chip(state: "off"))
    XCTAssertEqual(off.fill, .outline)
    XCTAssertEqual(off.tone, .muted)
    XCTAssertEqual(off.icon, "lightbulb-off")
  }

  func testUnknownAndOfflineAreInert() {
    XCTAssertEqual(paint(chip(state: "unknown")).fill, .dashed)
    XCTAssertFalse(paint(chip(state: "unknown")).tappable)
    let offline = paint(chip(state: "offline"))
    XCTAssertEqual(offline.icon, GlyphRule.offlineIcon)
    XCTAssertFalse(offline.tappable)
  }

  func testALockIsGuardedAndReadsSecuredOrExposedFromItsState() {
    let locked = paint(chip(family: "lock", state: "locked", icon: "lock"))
    XCTAssertEqual(locked.badge, .lock)
    XCTAssertEqual(locked.tone, .success)
    XCTAssertEqual(paint(chip(family: "lock", state: "unlocked", icon: "lock")).tone, .danger)
  }

  func testAnArmedChipPaintsTheArmedOutline() {
    let armed = ControlChipPaint.paint(
      of: chip(family: "lock", state: "locked", icon: "lock"), icon: "lock", busy: false, enabled: true, armed: true)
    XCTAssertTrue(armed.armed)
    XCTAssertEqual(armed.tone, .primary)
  }

  func testABusyOrDisabledChipIsNotTappable() {
    XCTAssertTrue(paint(chip(state: "on"), busy: true).spinner)
    XCTAssertFalse(paint(chip(state: "on"), busy: true).tappable)
    XCTAssertFalse(paint(chip(state: "on"), enabled: false).tappable)
  }

  func testAStateOnlyChipHasNoActionAndDrawsAnOutline() {
    let stateOnly = paint(chip(state: "on", verb: nil), enabled: false)
    XCTAssertEqual(stateOnly.fill, .outline)
    XCTAssertFalse(stateOnly.tappable)
  }
}
