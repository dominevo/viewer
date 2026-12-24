import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The device tone at the boundary (planning#1422): `heat` is drawn in its own colour, and a tone this build does not know is
/// `primary` on a lit tile and `muted` on any other. A missing tone stays muted. Colours are spelled out, so a palette that
/// carries another role under the name fails here.
final class DeviceToneTests: XCTestCase {
  private func tile(tone: String?, lit: Bool?) throws -> WatchTile {
    var raw: [String: Any] = [
      "ref": ["kind": "device", "deviceId": 7], "authority": 7, "kind": "climate", "name": "Living room",
      "stateText": ["text": "Heating"], "state": "heat", "guarded": false,
    ]
    raw["tone"] = tone
    raw["lit"] = lit
    return try XCTUnwrap(WatchTilesWire.decodeTile(raw))
  }

  private func words(_ text: String) -> [String: Any] { ["text": text] }

  // MARK: heat

  func testHeatHasItsOwnInkAndFillInBothThemes() throws {
    let tone = try tile(tone: "heat", lit: true).tone
    XCTAssertEqual(tone.rawValue, "heat")
    for (palette, ink, on) in [(Palette.dark, UInt32(0xf06ac0), UInt32(0x0c0a09)), (Palette.light, 0xc01a78, 0xffffff)] {
      XCTAssertEqual(tone.color(in: palette), PaletteColor(ink))
      XCTAssertEqual(tone.fillPair(in: palette).fill, PaletteColor(ink))
      XCTAssertEqual(tone.fillPair(in: palette).on, PaletteColor(on))
    }
  }

  func testALitHeatingCellIsFilledWithHeatAndAnUnlitOneIsRingedInIt() throws {
    let lit = LevelLook(try tile(tone: "heat", lit: true))
    XCTAssertEqual(lit.fill?.fillPair(in: .dark).fill, PaletteColor(0xf06ac0))
    XCTAssertEqual(lit.fill?.fillPair(in: .light).on, PaletteColor(0xffffff))
    let unlit = LevelLook(try tile(tone: "heat", lit: false))
    XCTAssertNil(unlit.fill)
    XCTAssertEqual(unlit.role?.color(in: .light), PaletteColor(0xc01a78))
  }

  func testHeatIsAnInkOfAWidgetTreeAndARoleOfADesign() throws {
    XCTAssertEqual(WidgetTileItems.ink(try tile(tone: "heat", lit: true).tone).rawValue, "heat")
    XCTAssertEqual(PaletteRole.named("heat")?.ink.rawValue, "heat")
    XCTAssertEqual(PaletteRole.named("heat")?.color(in: .dark), PaletteColor(0xf06ac0))
  }

  func testAGlyphOfAHeatingDeviceIsSolidInHeat() throws {
    let paint = GlyphRule.paint(
      state: "heat", tone: try tile(tone: "heat", lit: true).tone, hasPrimary: true, icon: "thermometer", guarded: false,
      busy: false, actionable: true)
    XCTAssertEqual(paint.fill, .solid)
    XCTAssertEqual(GlyphRule.colors(of: paint, in: .dark).background, PaletteColor(0xf06ac0))
  }

  func testThePersonsCalendarTintsDoNotOfferHeat() {
    XCTAssertNil(CalendarTint(rawValue: "heat"))
  }

  // MARK: the lit primary

  /// A lit device in the primary tone is the amber with a dark glyph, and so are the app's own primary buttons and the
  /// calendar tint a person picks.
  func testALitPrimaryDeviceAndThePrimaryButtonsAreAmberWithADarkInk() throws {
    let tone = try tile(tone: "primary", lit: true).tone
    let paint = GlyphRule.paint(
      state: "on", tone: tone, hasPrimary: true, icon: "lightbulb", guarded: false, busy: false, actionable: true)
    for (palette, fill) in [(Palette.dark, UInt32(0xf59e42)), (Palette.light, 0xe67e22)] {
      XCTAssertEqual(GlyphRule.colors(of: paint, in: palette).background, PaletteColor(fill))
      XCTAssertEqual(GlyphRule.colors(of: paint, in: palette).ink, PaletteColor(0x0c0a09))
      XCTAssertEqual(PaletteRole.primary.fillPair(in: palette).fill, PaletteColor(fill))
      XCTAssertEqual(PaletteRole.primary.fillPair(in: palette).on, PaletteColor(0x0c0a09))
    }
  }

  // MARK: unknown and missing

  func testAnUnknownToneIsPrimaryWhenLitAndMutedWhenNot() throws {
    XCTAssertEqual(try tile(tone: "sparkly", lit: true).tone, .primary)
    XCTAssertEqual(try tile(tone: "sparkly", lit: false).tone, .muted)
    XCTAssertEqual(try tile(tone: "sparkly", lit: nil).tone, .muted, "a hub that does not say `lit` claims nothing")
    XCTAssertEqual(LevelLook(try tile(tone: "sparkly", lit: true)).fill, .primary)
  }

  func testAMissingToneIsMutedEvenWhenLit() throws {
    for lit in [true, false, nil] {
      XCTAssertEqual(try tile(tone: nil, lit: lit).tone, .muted)
      XCTAssertEqual(try tile(tone: "", lit: lit).tone, .muted)
    }
  }

  func testTheDetailCardReadsAnUnknownToneByTheLitOfItsTile() throws {
    for (lit, expected) in [(true, WatchTileTone.primary), (false, .muted)] {
      let raw: [String: Any] = [
        "tile": [
          "ref": ["kind": "device", "deviceId": 7], "authority": 7, "name": "Living room", "stateText": words("Heating"),
          "tone": "heat", "lit": lit,
        ],
        "facts": [["id": "f", "text": words("21"), "tone": "sparkly"], ["id": "h", "text": words("On"), "tone": "heat"]],
        "badges": [["id": "b", "icon": "battery", "label": words("Battery"), "tone": "sparkly"]],
        "rows": [["id": "r", "pills": [["text": words("Eco"), "tone": "sparkly"]]]],
      ]
      let detail = try XCTUnwrap(WatchTilesWire.decodeDetailBody(raw))
      XCTAssertEqual(detail.facts.map(\.tone.rawValue), [expected.rawValue, "heat"])
      XCTAssertEqual(detail.badges.first?.tone, expected)
      XCTAssertEqual(detail.rows.first?.pills.first?.tone, expected)
    }
  }

  // MARK: the stored snapshot

  /// The tone goes through the file the widgets read, so what a complication draws is what the tile said when it was read.
  private func stored(tone: String?, lit: Bool?) throws -> WatchDeviceSnapshot {
    let entry = try XCTUnwrap(WatchDeviceSnapshot(tile: try tile(tone: tone, lit: lit), readAt: 10))
    return try JSONDecoder().decode(WatchDeviceSnapshot.self, from: JSONEncoder().encode(entry))
  }

  private func complication(_ entry: WatchDeviceSnapshot) -> WatchTileTone {
    WatchComplicationLook.make(entry: entry, now: 20, lastReadFailed: false).tone
  }

  private func running(_ entry: WatchDeviceSnapshot) -> WatchTileTone {
    let active = WatchDeviceSnapshot(
      deviceId: entry.deviceId, kind: entry.kind, name: entry.name, stateText: entry.stateText, value: nil, tone: entry.tone,
      activity: WatchTileActivity(running: true, startedAt: 1), readAt: entry.readAt)
    return WatchRunningLook.make(entry: active, metric: .since, now: 20, lastReadFailed: false).tone
  }

  func testAStoredToneKeepsHeatAndTheFallbackTheTileWasReadWith() throws {
    for (tone, lit, expected) in [
      ("heat", true, "heat"), ("heat", false, "heat"), ("sparkly", true, "primary"), ("sparkly", false, "muted"),
    ] {
      let entry = try stored(tone: tone, lit: lit)
      XCTAssertEqual(complication(entry).rawValue, expected, "\(tone) \(lit)")
      XCTAssertEqual(running(entry).rawValue, expected, "\(tone) \(lit)")
    }
    XCTAssertEqual(complication(try stored(tone: nil, lit: true)), .muted)
  }

  /// A file written by a newer build may hold a word this one does not know, and no `lit`: nothing is claimed.
  func testAWordTheFileHoldsAndThisBuildDoesNotKnowIsMuted() {
    let entry = WatchDeviceSnapshot(
      deviceId: 7, kind: "climate", name: "Living room", stateText: "x", value: nil, tone: "sparkly", readAt: 10)
    XCTAssertEqual(complication(entry), .muted)
    XCTAssertEqual(running(entry), .muted)
  }
}
