import XCTest

@testable import PushKitCore

/// The temperature line of a climate or water heater cell of the expanded notification (planning#1524): what the hub's
/// optional `thermal` field decodes to, how it travels to the chip, and the one line it prints and speaks.
final class ThermalLineTests: XCTestCase {
  private typealias Thermal = CameraControls.Thermal
  private let italy = Locale(identifier: "it_IT")
  private let us = Locale(identifier: "en_US")
  /// A number and a unit written in full never part at the end of a line.
  private let nbsp = "\u{00A0}"
  /// The word joiner after a range's dash: a line too long for its cell wraps at the arrow, never inside the range.
  private let wj = "\u{2060}"

  private func heat(current: Double? = 20.9, target: Double? = 19, unit: String = "°C") -> Thermal {
    Thermal(current: current, target: target, targetRange: nil, unit: unit)
  }

  private func range(current: Double? = 20.9, low: Double = 19, high: Double = 24.5, unit: String = "°C") -> Thermal {
    Thermal(current: current, target: nil, targetRange: .init(low: low, high: high), unit: unit)
  }

  private func shown(_ thermal: Thermal?, state: String? = "heat", locale: Locale? = nil) -> String? {
    ThermalLine.line(thermal, state: state, locale: locale ?? italy, preferredLanguages: ["it"])?.shown
  }

  private func spoken(_ thermal: Thermal?, state: String? = "heat", locale: Locale, language: String) -> String? {
    ThermalLine.line(thermal, state: state, locale: locale, preferredLanguages: [language])?.spoken
  }

  // MARK: the line

  func testCurrentThenTargetWithTheArrow() {
    XCTAssertEqual(shown(heat()), "20,9° → 19°")
  }

  func testARangeIsLowDashHighWithOneDegreeSign() {
    XCTAssertEqual(shown(range()), "20,9° → 19–\(wj)24,5°")
    XCTAssertEqual(shown(range())?.replacingOccurrences(of: wj, with: ""), "20,9° → 19–24,5°", "what the eye reads")
  }

  func testAnUnknownCurrentLeavesTheArrowAndTheTarget() {
    XCTAssertEqual(shown(heat(current: nil)), "→ 19°")
    XCTAssertEqual(shown(range(current: nil)), "→ 19–\(wj)24,5°")
  }

  func testAnUnknownTargetLeavesTheCurrentAlone() {
    XCTAssertEqual(shown(heat(target: nil)), "20,9°")
  }

  func testNothingKnownIsNoLine() {
    XCTAssertNil(shown(heat(current: nil, target: nil)))
    XCTAssertNil(shown(nil), "a tile without the field draws today's cell")
  }

  func testAnOffDeviceShowsOnlyTheCurrentTemperature() {
    XCTAssertEqual(shown(heat(), state: "off"), "20,9°", "the target is kept by the hub but is not being pursued")
    XCTAssertEqual(shown(range(), state: "off"), "20,9°")
    XCTAssertNil(shown(heat(current: nil), state: "off"), "off with no reading has nothing to say")
  }

  func testAnUnknownStateIsNotOff() {
    XCTAssertEqual(shown(heat(), state: nil), "20,9° → 19°")
  }

  func testTheDecimalSeparatorIsTheLocales() {
    XCTAssertEqual(shown(heat(), locale: us), "20.9° → 19°")
    XCTAssertEqual(shown(heat(), locale: italy), "20,9° → 19°")
  }

  func testAtMostOneDecimalAndNoTrailingZero() {
    XCTAssertEqual(shown(heat(current: 21.0, target: 19.5)), "21° → 19,5°")
    XCTAssertEqual(shown(heat(current: 20.94, target: 19.96)), "20,9° → 20°")
    XCTAssertEqual(shown(heat(current: 20.25, target: nil)), "20,3°", "a half rounds up, the way a thermostat shows it")
  }

  func testAMagnitudeNoRoomOrTankReachesIsUnknown() {
    XCTAssertEqual(shown(heat(current: 300, target: -100)), "300° → -100°", "the bounds themselves are readings")
    XCTAssertEqual(shown(heat(current: 300.1, target: 19)), "→ 19°")
    XCTAssertEqual(shown(heat(current: -100.1, target: 19)), "→ 19°")
    XCTAssertEqual(shown(heat(current: 20.9, target: 1234.5)), "20,9°")
    XCTAssertEqual(shown(heat(current: 20.9, target: -273.15)), "20,9°")
    XCTAssertNil(shown(heat(current: 9999, target: -9999)), "nothing believable is no line")
    XCTAssertEqual(shown(range(low: 19, high: 500)), "20,9°", "a range is known whole or not at all")
    XCTAssertEqual(shown(range(low: -500, high: 24.5)), "20,9°")
    XCTAssertEqual(shown(heat(current: 451, target: 66, unit: "°F")), "→ 66\(nbsp)°F", "the same bounds in either unit")
  }

  func testAValueThatIsNotANumberIsUnknown() {
    XCTAssertEqual(shown(heat(current: .nan, target: 19)), "→ 19°")
    XCTAssertEqual(shown(heat(current: 20.9, target: .infinity)), "20,9°")
    XCTAssertEqual(shown(range(low: -.infinity, high: 24.5)), "20,9°")
    XCTAssertNil(shown(heat(current: .nan, target: .nan)))
  }

  func testZeroIsAReadingAndANegativeKeepsItsSign() {
    XCTAssertEqual(shown(heat(current: 0, target: nil)), "0°", "zero is a temperature, not an unknown")
    XCTAssertEqual(shown(heat(current: -5.5, target: nil), locale: us), "-5.5°")
    XCTAssertEqual(shown(heat(current: -0.04, target: nil), locale: us), "0°", "a rounded zero has no sign")
  }

  func testFahrenheitIsWrittenInFull() {
    XCTAssertEqual(shown(heat(current: 69.8, target: 66, unit: "°F")), "69,8\(nbsp)°F → 66\(nbsp)°F")
    XCTAssertEqual(shown(range(current: 69.8, low: 66, high: 76.5, unit: "°F")), "69,8\(nbsp)°F → 66–\(wj)76,5\(nbsp)°F")
  }

  func testOnlyCelsiusAndFahrenheitAreUnits() {
    for unit in ["K", "C", "F", "°", "°c", "°K", "celsius", "%", "", "°C°F"] {
      XCTAssertNil(shown(heat(current: 21, target: 19, unit: unit)), "\(unit) is not a unit a cell prints")
    }
  }

  func testAUnitThatIsNotOneOfTheTwoDropsTheLineOnTheWire() throws {
    let decoded = try entries([
      device(#","thermal":{"current":294,"target":292,"targetRange":null,"unit":"K"}"#),
      device(#","thermal":{"current":20.9,"target":19,"targetRange":null,"unit":"C"}"#),
      device(#","thermal":{"current":69.8,"target":66,"targetRange":null,"unit":"°F"}"#),
    ])
    XCTAssertEqual(decoded.count, 3, "every tile is still there")
    XCTAssertEqual(decoded.map { $0.thermal?.unit }, [nil, nil, "°F"])
  }

  // MARK: VoiceOver

  func testItIsSpokenInWordsNeverAsAnArrow() {
    XCTAssertEqual(spoken(heat(), locale: us, language: "en"), "20.9°, set to 19°")
    XCTAssertEqual(spoken(heat(), locale: italy, language: "it"), "20,9°, impostato a 19°")
    XCTAssertEqual(spoken(range(), locale: us, language: "en"), "20.9°, set between 19° and 24.5°")
    XCTAssertEqual(spoken(range(), locale: italy, language: "it"), "20,9°, impostato tra 19° e 24,5°")
    XCTAssertEqual(spoken(heat(current: nil), locale: us, language: "en"), "set to 19°")
    XCTAssertEqual(spoken(heat(target: nil), locale: us, language: "en"), "20.9°")
    XCTAssertEqual(spoken(heat(), state: "off", locale: us, language: "en"), "20.9°")
    XCTAssertEqual(
      spoken(heat(current: 69.8, target: 66, unit: "°F"), locale: us, language: "en"), "69.8\(nbsp)°F, set to 66\(nbsp)°F")
    for thermal in [heat(), range(), heat(current: nil)] {
      let words = spoken(thermal, locale: italy, language: "it") ?? ""
      XCTAssertFalse(words.contains("→") || words.contains("–") || words.contains(wj), "a symbol is read as a symbol or skipped: \(words)")
    }
  }

  func testALanguageWithoutATableIsSpokenInEnglish() {
    XCTAssertEqual(spoken(heat(), locale: us, language: "de"), "20.9°, set to 19°")
  }

  // MARK: the wire

  private func device(_ extra: String) -> String {
    """
    {"kind":"device","deviceId":7,"name":"Room 2","family":"climate","ik":"thermometer",\
    "state":{"known":true,"value":"heat"},"control":{"kind":"toggle","actionId":"climate.off","label":"Turn off"},\
    "confirm":false,"guarded":false\(extra)}
    """
  }

  private func entries(_ items: [String]) throws -> [CameraControls.DeviceEntry] {
    let body = Data(#"{"deviceId":101,"listedAt":1999900000,"version":"AbCd-_1234x","items":[\#(items.joined(separator: ","))]}"#.utf8)
    return try XCTUnwrap(CameraControls.parsePreview(body)).entries.compactMap {
      if case .device(let device) = $0 { return device }
      return nil
    }
  }

  func testTheThreeShapesTheHubSendsDecode() throws {
    let decoded = try entries([
      device(#","thermal":{"current":20.9,"target":19,"targetRange":null,"unit":"°C"}"#),
      device(#","thermal":{"current":20.9,"target":null,"targetRange":{"low":19,"high":24.5},"unit":"°C"}"#),
      device(#","thermal":{"current":null,"target":19,"targetRange":null,"unit":"°C"}"#),
    ])
    XCTAssertEqual(decoded.map(\.thermal), [heat(), range(), heat(current: nil)])
  }

  func testATileWithoutTheFieldIsTodaysTile() throws {
    let decoded = try entries([device(""), device(#","thermal":null"#)])
    XCTAssertEqual(decoded.count, 2)
    XCTAssertEqual(decoded.map(\.thermal), [nil, nil])
    XCTAssertEqual(decoded[0].state, "heat")
  }

  func testAMalformedFieldDropsOnlyTheLineNeverTheTile() throws {
    let malformed = [
      #","thermal":"warm""#,
      #","thermal":[20.9,19]"#,
      #","thermal":{"current":"20.9","target":19,"targetRange":null,"unit":"°C"}"#,
      #","thermal":{"current":20.9,"target":19,"targetRange":null}"#,
      #","thermal":{"current":20.9,"target":19,"targetRange":null,"unit":""}"#,
      #","thermal":{"current":20.9,"target":19,"targetRange":null,"unit":7}"#,
      #","thermal":{"current":20.9,"target":19,"targetRange":null,"unit":"degrees of something long"}"#,
      #","thermal":{"current":20.9,"target":19,"targetRange":{"low":19,"high":24.5},"unit":"°C"}"#,
      #","thermal":{"current":20.9,"target":null,"targetRange":{"low":24.5,"high":19},"unit":"°C"}"#,
      #","thermal":{"current":20.9,"target":null,"targetRange":{"low":19},"unit":"°C"}"#,
    ]
    let decoded = try entries(malformed.map(device))
    XCTAssertEqual(decoded.count, malformed.count, "every tile is still there")
    for (index, entry) in decoded.enumerated() {
      XCTAssertNil(entry.thermal, "case \(index) has no line")
      XCTAssertEqual(entry.name, "Room 2")
      XCTAssertEqual(entry.control?.actionID, "climate.off", "and keeps its action")
    }
  }

  func testTheTrpcListCarriesTheFieldToo() throws {
    let body = Data(
      #"{"result":{"data":{"json":{"entries":[\#(device(#","thermal":{"current":20.9,"target":19,"targetRange":null,"unit":"°C"}"#))]}}}}"#
        .utf8)
    guard case .device(let entry)? = try XCTUnwrap(CameraControls.parseList(body)).first else { return XCTFail("device") }
    XCTAssertEqual(entry.thermal, heat())
  }

  // MARK: to the chip, and not into the cache

  func testTheChipCarriesTheFieldAndPrintsItsLine() throws {
    let decoded = try entries([device(#","thermal":{"current":20.9,"target":19,"targetRange":null,"unit":"°C"}"#), device("")])
    let chips = ControlChips.chips(from: decoded.map(CameraControls.Entry.device), preferredLanguages: ["it"])
    XCTAssertEqual(chips[0].thermal, heat())
    XCTAssertEqual(chips[0].temperatureLine(locale: italy, preferredLanguages: ["it"])?.shown, "20,9° → 19°")
    XCTAssertEqual(chips[0].actionLine, "Spegni", "the action line is today's, in the phone's language")
    XCTAssertNil(chips[1].thermal)
    XCTAssertNil(chips[1].temperatureLine(locale: italy, preferredLanguages: ["it"]))
  }

  func testAnOffChipPrintsOnlyTheCurrentTemperature() {
    let entry = CameraControls.DeviceEntry(
      deviceID: 7, name: "Room 2", family: "climate", iconKey: nil, state: "off", control: nil, confirm: false, guarded: false,
      thermal: heat())
    let chip = ControlChips.chips(from: [.device(entry)])[0]
    XCTAssertEqual(chip.temperatureLine(locale: italy, preferredLanguages: ["it"])?.shown, "20,9°")
  }

  /// A reading is state: the cached list is state-free, so a temperature read at delivery is never drawn as now.
  func testTheCachedListKeepsNoTemperature() throws {
    let decoded = try entries([device(#","thermal":{"current":20.9,"target":19,"targetRange":null,"unit":"°C"}"#)])
    let preview = CameraControls.Preview(
      deviceID: 101, entries: decoded.map(CameraControls.Entry.device), listedAt: Date(timeIntervalSince1970: 1), version: "AbCd-_1234x")
    guard case .device(let stored)? = preview.stateFree.entries.first else { return XCTFail("device") }
    XCTAssertNil(stored.thermal)
    XCTAssertNil(stored.state)

    let directory = FileManager.default.temporaryDirectory.appendingPathComponent("thermal-\(UUID().uuidString)")
    addTeardownBlock { try? FileManager.default.removeItem(at: directory) }
    let cache = ControlsPreviewCache(directory: directory)
    cache.write(preview, readAt: Date())
    guard case .device(let read)? = cache.read(deviceID: 101, version: "AbCd-_1234x")?.entries.first else { return XCTFail("cached") }
    XCTAssertEqual(read.name, "Room 2")
    XCTAssertNil(read.thermal)
  }
}
