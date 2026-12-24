import XCTest

@testable import PushKitCore

final class PaletteCategoryTests: XCTestCase {
  func testPaletteCarriesTheThemeTokens() {
    XCTAssertEqual(Palette.dark.background, PaletteColor(0x0c0a09))
    XCTAssertEqual(Palette.dark.primary, PaletteColor(0xf59e42))
    XCTAssertEqual(Palette.light.primary, PaletteColor(0xe67e22))
    XCTAssertEqual(Palette.light.warningOn, PaletteColor(0xffffff))
    XCTAssertEqual(PaletteColor(0xff8000).green, 128.0 / 255, accuracy: 0.0001)
  }

  func testCategoryOfTheTwoVocabularies() {
    let expected: [(String, ControlCategory)] = [
      ("light", .light), ("lock", .lock), ("gate", .cover), ("garage", .cover), ("alarm", .lock), ("cover", .cover),
      ("sensor-binary", .sensor), ("sensor-measurement", .sensor), ("switch", .plug), ("climate", .climate),
      ("heater", .climate), ("water-heater", .climate), ("camera", .camera), ("fan", .other), ("action", .other), ("never-heard-of", .other),
    ]
    for (vocabulary, category) in expected { XCTAssertEqual(ControlCategory.of(vocabulary), category, vocabulary) }
  }

  func testRoleMapping() {
    XCTAssertEqual(ControlCategory.light.role(state: "on"), .primary)
    XCTAssertEqual(ControlCategory.lock.role(state: "locked"), .success)
    XCTAssertEqual(ControlCategory.lock.role(state: "unlocked"), .danger)
    XCTAssertEqual(ControlCategory.lock.role(state: "open"), .danger)
    XCTAssertEqual(ControlCategory.lock.role(state: nil), .info, "an unknown state is neither secured nor exposed")
    XCTAssertEqual(ControlCategory.lock.role(state: "unknown"), .info)
    for state in ["open", "closed", "partial", nil] {
      XCTAssertEqual(ControlCategory.cover.role(state: state), .primary, "a blind is never a verdict: \(state ?? "nil")")
    }
    XCTAssertEqual(ControlCategory.sensor.role(state: "active"), .info)
    XCTAssertEqual(ControlCategory.plug.role(state: "on"), .primary)
    XCTAssertEqual(ControlCategory.climate.role(state: "on"), .primary)
    XCTAssertEqual(ControlCategory.camera.role(state: nil), .live)
    XCTAssertEqual(ControlCategory.other.role(state: "on"), .primary)
  }

  func testAClimateDeviceTakesTheColourOfItsModeAndAutoIsTheAccent() {
    for family in ["climate", "water-heater"] {
      let category = ControlCategory.of(family)
      for state in ["heat", "heating"] { XCTAssertEqual(category.role(state: state), .heat, state) }
      for state in ["cool", "cooling"] { XCTAssertEqual(category.role(state: state), .info, state) }
      for state in ["auto", "heat_cool", "fan_only", "dry", "eco", "heat_pump", "on", nil] {
        XCTAssertEqual(category.role(state: state), .primary, state ?? "nil")
      }
    }
  }

  /// A control chip's state is always the device's own mode, and a water heater names its own: any running word is lit.
  func testAClimateChipIsLitInEveryRunningMode() {
    for state in ["heat", "cool", "auto", "heat_cool", "fan_only", "dry", "eco", "electric", "on"] {
      XCTAssertTrue(ControlCategory.climate.isChipLit(state: state), state)
    }
    for state in ["off", "idle", "unknown", "offline", "", nil] {
      XCTAssertFalse(ControlCategory.climate.isChipLit(state: state), state ?? "nil")
    }
    for category in [ControlCategory.light, .plug, .cover, .lock, .sensor, .other] {
      for state in ["on", "off", "open", "closed", "locked", "eco", nil] {
        XCTAssertEqual(category.isChipLit(state: state), category.isLit(state: state), "only climate differs")
      }
    }
  }

  /// A widget's first value can be any text of the device, so only the words known to mean running light it.
  func testAClimateWidgetIsLitOnlyByAKnownWord() {
    let style = WidgetStyle(category: "climate")
    for state in ["heat", "cool", "heat_cool", "auto", "dry", "fan_only", "heating", "cooling", "on", "open", "active", "unlocked"] {
      XCTAssertTrue(style.isLit(state: state), state)
    }
    for state in ["Good", "unavailable", "eco", "off", "idle", "unknown", "", nil] {
      XCTAssertFalse(style.isLit(state: state), state ?? "nil")
    }
  }

  func testAnOpenGarageOrGateIsTheAccentAndLit() {
    for family in ["garage", "gate"] {
      let category = ControlCategory.of(family)
      XCTAssertEqual(category.role(state: "open"), .primary, family)
      XCTAssertTrue(category.isLit(state: "open"), family)
      XCTAssertFalse(category.isLit(state: "closed"), family)
    }
  }

  /// The widget editor stores its yellow choice as the category `light` (`WIDGET_COLOR_CHOICES`): a colour a person picked,
  /// not a device that is on.
  func testAWidgetKeepsTheYellowAPersonPicked() {
    XCTAssertEqual(WidgetStyle(category: "light").paletteRole(state: "on"), .warning)
    XCTAssertEqual(WidgetStyle(category: "light").paletteRole(state: nil), .warning)
    XCTAssertEqual(WidgetStyle(category: "climate").paletteRole(state: "heat"), .heat)
    XCTAssertEqual(WidgetStyle(colorRole: "sensor").paletteRole(state: nil), .info)
  }

  func testRoleResolvesToThePaletteToken() {
    XCTAssertEqual(PaletteRole.warning.color(in: .dark), Palette.dark.warning)
    XCTAssertEqual(PaletteRole.live.color(in: .light), Palette.light.live)
    XCTAssertEqual(PaletteRole.danger.fillPair(in: .light).on, Palette.light.dangerOn)
    XCTAssertEqual(ControlCategory.Section.cameras.role, .live)
    XCTAssertEqual(ControlCategory.Section.favourites.role.color(in: .dark), Palette.dark.favourite)
    XCTAssertEqual(ControlCategory.Section.rooms.role, .warning)
  }

  func testMixingOverTheSurface() {
    let black = PaletteColor(0x000000), white = PaletteColor(0xffffff)
    XCTAssertEqual(white.mixed(over: black, amount: 0.22), PaletteColor(0x383838))
    XCTAssertEqual(white.mixed(over: black, amount: 0), black)
    XCTAssertEqual(white.mixed(over: black, amount: 4), white, "clamped")
    XCTAssertEqual(Palette.dark.warning.mixed(over: Palette.dark.surface, amount: 0.22), PaletteColor(0x4d3e1a))
  }

  func testLitState() {
    XCTAssertTrue(ControlCategory.light.isLit(state: "on"))
    XCTAssertFalse(ControlCategory.light.isLit(state: "off"))
    XCTAssertFalse(ControlCategory.plug.isLit(state: nil))
    XCTAssertTrue(ControlCategory.lock.isLit(state: "locked"), "a locked door is lit in success")
    XCTAssertTrue(ControlCategory.lock.isLit(state: "unlocked"))
    XCTAssertFalse(ControlCategory.lock.isLit(state: nil))
    XCTAssertTrue(ControlCategory.cover.isLit(state: "open"))
    XCTAssertTrue(ControlCategory.cover.isLit(state: "partial"))
    XCTAssertFalse(ControlCategory.cover.isLit(state: "closed"), "a closed blind is the resting state")
    XCTAssertFalse(ControlCategory.cover.isLit(state: nil))
  }
}
