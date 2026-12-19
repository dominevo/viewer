import XCTest

@testable import PushKitCore

final class WidgetDesignTests: XCTestCase {
  private func decode(_ json: String) throws -> WidgetDesign {
    try JSONDecoder().decode(WidgetDesign.self, from: Data(json.utf8))
  }

  /// A minimal v1 design with the given extra members.
  private func v1(_ extra: String = "", template: String = "value") -> String {
    #"{"version":1,"id":"x","name":"n","families":["small"],"template":"\#(template)","bindings":[{"key":"main","deviceId":101}]\#(extra)}"#
  }

  func testDecodesTheRealV1ListTheHubPublishes() throws {
    let list = try XCTUnwrap(WidgetDesignList.decode(try WidgetFixtures.publishedV1()))
    XCTAssertEqual(
      list.designs.map(\.template), [.deviceState, .value, .gauge, .cameraSnapshot, .multi])
    XCTAssertEqual(
      list.designs[0].families,
      [.small, .medium, .accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner])
    XCTAssertEqual(list.designs.map(\.tap), [.primaryAction, .openDevice, .openDevice, .openCameraLive, .openApp])
    XCTAssertEqual(list.designs[1].style.colorRole, "sensor")
    XCTAssertEqual(list.designs[1].primary, WidgetBinding(key: "main", deviceId: 102, path: "temperature"))
    XCTAssertEqual(list.designs[4].bindings.map(\.key), ["a", "b"])
    XCTAssertTrue(list.designs.allSatisfy { $0.version == 1 })
  }

  func testTheOldPhaseADraftShapeIsRefused() throws {
    // camelCase template, a bindings MAP, no per-design version: the draft the app no longer writes.
    let draft = #"""
      {"version":1,"designs":[{"id":"d1","name":"Tank","families":["systemSmall"],"template":"deviceState",
       "bindings":{"primary":{"deviceId":7}},"tap":"openDevice"}]}
      """#
    XCTAssertNil(WidgetDesignList.decode(Data(draft.utf8)))
  }

  func testADesignOfAnotherVersionIsRefused() {
    XCTAssertThrowsError(try decode(v1().replacingOccurrences(of: #""version":1"#, with: #""version":2"#)))
    XCTAssertThrowsError(try decode(v1().replacingOccurrences(of: #""version":1,"#, with: "")))
  }

  func testDecodesAFullGaugeWithBothRangeKinds() throws {
    let design = try decode(
      """
      {"version":1,"id":"d1","name":"Tank","families":["small","accessoryCircular"],"template":"gauge",
       "bindings":[{"key":"main","deviceId":107,"cap":"level","path":"value"}],
       "style":{"category":"sensor","icon":"droplet"},"format":{"unit":"L","precision":0},
       "range":{"min":{"kind":"fixed","value":5},
                "max":{"kind":"device","binding":{"key":"max","deviceId":108,"path":"capacity"}}},
       "tap":"open-camera-live"}
      """)
    XCTAssertEqual(design.template, .gauge)
    XCTAssertEqual(design.families, [.small, .accessoryCircular])
    XCTAssertEqual(design.primary, WidgetBinding(key: "main", deviceId: 107, cap: "level", path: "value"))
    XCTAssertEqual(design.range?.min, .fixed(5))
    XCTAssertEqual(design.range?.max, .device(WidgetBinding(key: "max", deviceId: 108, path: "capacity")))
    XCTAssertEqual(design.tap, .openCameraLive)
    XCTAssertEqual(
      design.readPlan,
      [WidgetBinding(key: "main", deviceId: 107, cap: "level", path: "value"), WidgetBinding(key: "max", deviceId: 108, path: "capacity")])
  }

  func testEncodingWritesTheV1ShapeBack() throws {
    let list = try XCTUnwrap(WidgetDesignList.decode(try WidgetFixtures.publishedV1()))
    let json = try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(list.encode())) as? [String: Any])
    let first = try XCTUnwrap((json["designs"] as? [[String: Any]])?.first)
    XCTAssertEqual(first["template"] as? String, "device-state")
    XCTAssertEqual(first["tap"] as? String, "primary-action")
    XCTAssertEqual(first["version"] as? Int, 1)
    XCTAssertTrue(first["bindings"] is [Any])
    XCTAssertEqual(WidgetDesignList.decode(try XCTUnwrap(list.encode())), list)
  }

  func testAWordTheSchemaDoesNotHaveIsUnsupportedNotAFailure() throws {
    let design = try decode(v1(template: "clock"))
    XCTAssertEqual(design.template, .unsupported("clock"))
    XCTAssertEqual(design.tap, .openApp)
  }

  func testAnUnknownRangeKindReadsAsAMissingEnd() throws {
    let design = try decode(
      v1(#","range":{"min":{"kind":"formula","value":1},"max":{"kind":"fixed","value":9}}"#, template: "gauge"))
    XCTAssertNil(design.range?.min)
    XCTAssertEqual(design.range?.max, .fixed(9))
  }

  func testAnUnknownTapNeverActs() throws {
    XCTAssertEqual(try decode(v1(#","tap":"self-destruct""#)).tap, .openApp)
  }

  func testAnEntryThatIsACategoryWordColoursLikeThatCategory() {
    let style = WidgetStyle(colorRole: "lock")
    XCTAssertEqual(style.paletteRole(state: "locked"), .success)
    XCTAssertEqual(style.paletteRole(state: "unlocked"), .danger)
    XCTAssertEqual(WidgetStyle(colorRole: "live").paletteRole(state: nil), .live)
    XCTAssertEqual(WidgetStyle(colorRole: "person").paletteRole(state: nil), .primary)
  }

  func testRoundTripKeepsRangeShape() throws {
    let end = WidgetRangeEnd.device(WidgetBinding(deviceId: 3))
    let data = try JSONEncoder().encode(end)
    let json = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    XCTAssertEqual(json["kind"] as? String, "device")
    XCTAssertNotNil(json["binding"])
    XCTAssertEqual(try JSONDecoder().decode(WidgetRangeEnd.self, from: data), end)
  }

  func testAnUnreadableStoreIsAnEmptyList() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let store = WidgetDesignStore(directory: directory)
    XCTAssertEqual(store.load().designs, [])
    XCTAssertTrue(store.save(WidgetDesignList(designs: WidgetFixtures.designs)))
    XCTAssertEqual(store.design(id: "fixture-tank")?.template, .gauge)
    try Data("nope".utf8).write(to: directory.appendingPathComponent(WidgetDesignStore.fileName))
    XCTAssertEqual(store.load().designs, [])
  }

  func testReadLaysAnswersBackByPosition() async throws {
    let design = WidgetFixtures.designs[2]
    let values = await WidgetDesignValues.read(design, from: WidgetFixtures.source)
    XCTAssertEqual(values.primary.number, 512)
    XCTAssertNil(values.min)
    XCTAssertEqual(values.max?.number, 1000)
    XCTAssertEqual(WidgetGauge.fraction(design: design, values: values), 0.512)
  }
}

final class WidgetFormattingTests: XCTestCase {
  private let en = Locale(identifier: "en_US")
  private let it = Locale(identifier: "it_IT")

  func testTemperatureConversion() throws {
    XCTAssertEqual(try XCTUnwrap(WidgetUnits.convert(100, quantity: "temperature", to: "°F")), 212, accuracy: 1e-9)
    XCTAssertEqual(try XCTUnwrap(WidgetUnits.convert(0, quantity: "temperature", to: "K")), 273.15, accuracy: 1e-9)
    XCTAssertEqual(try XCTUnwrap(WidgetUnits.convert(21.5, quantity: "temperature", to: "°C")), 21.5, accuracy: 1e-9)
    XCTAssertEqual(try XCTUnwrap(WidgetUnits.convert(-40, quantity: "temperature", to: "F")), -40, accuracy: 1e-9)
  }

  func testPowerEnergyPressureLength() throws {
    XCTAssertEqual(try XCTUnwrap(WidgetUnits.convert(1500, quantity: "power", to: "kW")), 1.5, accuracy: 1e-9)
    XCTAssertEqual(try XCTUnwrap(WidgetUnits.convert(2500, quantity: "energy", to: "kWh")), 2.5, accuracy: 1e-9)
    XCTAssertEqual(try XCTUnwrap(WidgetUnits.convert(101_325, quantity: "pressure", to: "hPa")), 1013.25, accuracy: 1e-9)
    XCTAssertEqual(try XCTUnwrap(WidgetUnits.convert(1609.344, quantity: "length", to: "mi")), 1, accuracy: 1e-9)
    XCTAssertEqual(try XCTUnwrap(WidgetUnits.convert(42, quantity: "percent", to: "%")), 42, accuracy: 1e-9)
  }

  func testAnUnknownPairIsNotConverted() {
    XCTAssertNil(WidgetUnits.convert(5, quantity: "power", to: "horsepower"))
    XCTAssertNil(WidgetUnits.convert(5, quantity: nil, to: "kW"))
    XCTAssertNil(WidgetUnits.convert(5, quantity: "luminosity", to: "lx"))
  }

  func testMeasurementConvertsThenFormatsWithLocaleSeparator() {
    let value = WidgetValue(value: .number(21.5), quantity: "temperature", display: WidgetValueDisplay(unit: "°F", precision: 1))
    XCTAssertEqual(WidgetFormatter.measurement(value, format: WidgetFormat(), locale: en), "70.7°F")
    XCTAssertEqual(WidgetFormatter.measurement(value, format: WidgetFormat(), locale: it), "70,7°F")
  }

  func testDesignFormatWinsOverTheHubDisplay() {
    let value = WidgetValue(value: .number(1500), quantity: "power", display: WidgetValueDisplay(unit: "W", precision: 0))
    XCTAssertEqual(WidgetFormatter.measurement(value, format: WidgetFormat(unit: "kW", precision: 2), locale: it), "1,50\u{00A0}kW")
  }

  func testPrecisionPadsAndDefaultTrimsToOneDigit() {
    XCTAssertEqual(WidgetFormatter.number(3, precision: 2, locale: en), "3.00")
    XCTAssertEqual(WidgetFormatter.number(3, precision: nil, locale: en), "3")
    XCTAssertEqual(WidgetFormatter.number(3.14159, precision: nil, locale: en), "3.1")
    XCTAssertEqual(WidgetFormatter.number(1234.5, precision: 0, locale: en), "1235")
  }

  func testAMissingValueIsADashNeverZero() {
    for reason: WidgetValueReason? in [nil, .noValue, .notVisible, .readFailed] {
      let value = WidgetValue(value: nil, reason: reason)
      XCTAssertEqual(WidgetFormatter.measurement(value, format: WidgetFormat(unit: "kW", precision: 1), locale: en), "—")
      XCTAssertEqual(WidgetFormatter.bareNumber(value, format: WidgetFormat(), locale: en), "—")
    }
    XCTAssertEqual(WidgetFormatter.measurement(WidgetValue(value: .number(0)), format: WidgetFormat(), locale: en), "0")
    XCTAssertEqual(WidgetFormatter.measurement(WidgetValue(value: .number(.nan)), format: WidgetFormat(), locale: en), "—")
    XCTAssertEqual(WidgetFormatter.measurement(WidgetValue(value: .text("on")), format: WidgetFormat(), locale: en), "—")
  }

  func testStateWords() {
    XCTAssertEqual(WidgetText.state("locked", preferredLanguages: ["it"]), "Chiusa")
    XCTAssertEqual(WidgetText.state("locked", preferredLanguages: ["en"]), "Locked")
    XCTAssertEqual(WidgetText.state("weird", preferredLanguages: ["en"]), "weird")
    XCTAssertEqual(WidgetText.state(nil), "—")
  }

  func testValueDecodesTheHubAnswer() throws {
    let json = #"{"value":21.5,"quantity":"temperature","display":{"unit":"°C","precision":1}}"#
    let value = try JSONDecoder().decode(WidgetValue.self, from: Data(json.utf8))
    XCTAssertEqual(value.number, 21.5)
    let none = try JSONDecoder().decode(WidgetValue.self, from: Data(#"{"value":null,"reason":"not-visible"}"#.utf8))
    XCTAssertNil(none.value)
    XCTAssertEqual(none.reason, .notVisible)
    let state = try JSONDecoder().decode(WidgetValue.self, from: Data(#"{"value":"locked"}"#.utf8))
    XCTAssertEqual(state.value?.text, "locked")
  }
}

final class WidgetContentTests: XCTestCase {
  private let en = Locale(identifier: "en_US")

  /// A template word this build has never heard: one notice, no value, no crash. Every published template is drawn.
  func testAnUnknownTemplateShowsTheNoticeAndNoValue() {
    let design = WidgetDesign(id: "u", name: "U", families: [], template: .unsupported("clock"), bindings: [])
    let content = WidgetContent.make(design: design, values: WidgetDesignValues(), locale: en, preferredLanguages: ["en"])
    XCTAssertTrue(content.unsupported)
    XCTAssertEqual(content.headline, "Not supported in this version")
    XCTAssertEqual(content.number, "—")
    XCTAssertNil(content.fraction)
    XCTAssertEqual(
      WidgetContent.make(design: design, values: WidgetDesignValues(), locale: en, preferredLanguages: ["it"]).headline,
      "Non supportato in questa versione")
    for template in [WidgetTemplate.cameraSnapshot, .multi] {
      let drawn = WidgetDesign(id: "u", name: "U", families: [], template: template, bindings: [])
      XCTAssertFalse(WidgetContent.make(design: drawn, values: WidgetDesignValues(), locale: en).unsupported, "\(template)")
    }
  }

  func testGaugeWithNullValueHasNoArcAndADash() {
    let design = WidgetFixtures.designs[2]
    let values = WidgetDesignValues(primary: .missing(.readFailed), max: WidgetValue(value: .number(1000)))
    let content = WidgetContent.make(design: design, values: values, locale: en)
    XCTAssertNil(content.fraction)
    XCTAssertEqual(content.number, "—")
    XCTAssertEqual(content.headline, "—")
  }

  func testGaugeFillsFromDeviceBoundMax() {
    let values = WidgetDesignValues(primary: WidgetValue(value: .number(250)), max: WidgetValue(value: .number(1000)))
    let content = WidgetContent.make(design: WidgetFixtures.designs[2], values: values, locale: en)
    XCTAssertEqual(content.fraction, 0.25)
    XCTAssertEqual(content.number, "250")
    XCTAssertTrue(content.isGauge)
  }

  func testLockStateIsLitAndColouredBySecurity() {
    let design = WidgetFixtures.designs[0]
    let locked = WidgetContent.make(
      design: design, values: WidgetDesignValues(primary: WidgetValue(value: .text("locked"))), preferredLanguages: ["en"])
    XCTAssertEqual(locked.headline, "Locked")
    XCTAssertEqual(locked.role, .success)
    XCTAssertTrue(locked.lit)
    let open = WidgetContent.make(
      design: design, values: WidgetDesignValues(primary: WidgetValue(value: .text("unlocked"))), preferredLanguages: ["en"])
    XCTAssertEqual(open.role, .danger)
  }

  func testUnknownIconFallsBackToTheNeutralOne() {
    let design = WidgetDesign(
      id: "i", name: "I", families: [], template: .value, bindings: [], style: WidgetStyle(icon: "no-such-icon"))
    XCTAssertEqual(WidgetContent.make(design: design, values: WidgetDesignValues()).iconKey, ControlIcon.neutralKey)
  }

  func testValueTemplateConvertsAndCarriesTheUnit() {
    let design = WidgetFixtures.designs[1]
    let values = WidgetDesignValues(
      primary: WidgetValue(value: .number(21.5), quantity: "temperature"))
    let content = WidgetContent.make(design: design, values: values, locale: en)
    XCTAssertEqual(content.headline, "21.5°C")
    XCTAssertEqual(content.unit, "°C")
    XCTAssertFalse(content.lit)
  }
}

final class WidgetDeepLinkTests: XCTestCase {
  func testTapDecidesTheTarget() {
    let base = WidgetFixtures.designs[1]
    func link(_ tap: WidgetTap) -> String? {
      let design = WidgetDesign(
        id: base.id, name: base.name, families: [], template: base.template, bindings: base.bindings, tap: tap)
      return WidgetDeepLink.url(for: design, scheme: "dominevo")?.absoluteString
    }
    XCTAssertEqual(link(.openDevice), "dominevo://device/102")
    XCTAssertEqual(link(.primaryAction), "dominevo://device/102")
    XCTAssertEqual(link(.openCameraLive), "dominevo://camera/102")
    XCTAssertEqual(link(.openApp), "dominevo://home")
  }

  func testNoBindingOpensTheHome() {
    let design = WidgetDesign(id: "n", name: "n", families: [], template: .value, bindings: [], tap: .openDevice)
    XCTAssertEqual(WidgetDeepLink.url(for: design, scheme: "")?.absoluteString, "dominevo://home")
  }
}

final class WidgetGaugeTests: XCTestCase {
  func testFractionInsideTheRange() {
    XCTAssertEqual(WidgetGauge.fraction(value: 25, min: 0, max: 100), 0.25)
    XCTAssertEqual(WidgetGauge.fraction(value: 15, min: 10, max: 20), 0.5)
  }

  func testFractionClampsBothWays() {
    XCTAssertEqual(WidgetGauge.fraction(value: 150, min: 0, max: 100), 1)
    XCTAssertEqual(WidgetGauge.fraction(value: -5, min: 0, max: 100), 0)
  }

  func testNoArcWhenTheRangeIsInvalid() {
    XCTAssertNil(WidgetGauge.fraction(value: 5, min: 10, max: 10))
    XCTAssertNil(WidgetGauge.fraction(value: 5, min: 10, max: 2))
    XCTAssertNil(WidgetGauge.fraction(value: 5, min: nil, max: 10))
    XCTAssertNil(WidgetGauge.fraction(value: 5, min: 0, max: nil))
    XCTAssertNil(WidgetGauge.fraction(value: nil, min: 0, max: 10))
    XCTAssertNil(WidgetGauge.fraction(value: .nan, min: 0, max: 10))
    XCTAssertNil(WidgetGauge.fraction(value: 5, min: 0, max: .infinity))
  }

  func testFixedEndsAreTypedInTheDisplayUnit() {
    let design = WidgetDesign(
      id: "f", name: "f", families: [], template: .gauge, bindings: [WidgetBinding(deviceId: 1)],
      format: WidgetFormat(unit: "°F"), range: WidgetRange(min: .fixed(32), max: .fixed(212)))
    let values = WidgetDesignValues(primary: WidgetValue(value: .number(50), quantity: "temperature"))
    XCTAssertEqual(try XCTUnwrap(WidgetGauge.fraction(design: design, values: values)), 0.5, accuracy: 1e-9)
    // A device-bound end stays base: 0 degC .. 100 degC read from a device gives the same arc.
    let bound = WidgetDesign(
      id: "b", name: "b", families: [], template: .gauge, bindings: [WidgetBinding(deviceId: 1)],
      format: WidgetFormat(unit: "°F"),
      range: WidgetRange(min: .device(WidgetBinding(deviceId: 2)), max: .device(WidgetBinding(deviceId: 3))))
    let read = WidgetDesignValues(primary: values.primary, min: WidgetValue(value: .number(0)), max: WidgetValue(value: .number(100)))
    XCTAssertEqual(try XCTUnwrap(WidgetGauge.fraction(design: bound, values: read)), 0.5, accuracy: 1e-9)
    // Without the conversion the fixed range 32..212 read as base would give (50-32)/180 = 0.1.
    XCTAssertNotEqual(WidgetGauge.fraction(design: design, values: values), 0.1)
  }

  func testDeviceBoundEndNeedsItsRead() {
    let design = WidgetDesign(
      id: "g", name: "g", families: [], template: .gauge,
      bindings: [WidgetBinding(deviceId: 1)],
      range: WidgetRange(min: .fixed(0), max: .device(WidgetBinding(deviceId: 2))))
    let primary = WidgetValue(value: .number(50))
    XCTAssertNil(WidgetGauge.fraction(design: design, values: WidgetDesignValues(primary: primary, max: .missing(.readFailed))))
    XCTAssertNil(WidgetGauge.fraction(design: design, values: WidgetDesignValues(primary: primary)))
    XCTAssertEqual(
      WidgetGauge.fraction(design: design, values: WidgetDesignValues(primary: primary, max: WidgetValue(value: .number(200)))), 0.25)
    XCTAssertNil(WidgetGauge.fraction(design: design, values: WidgetDesignValues(primary: .missing(), max: WidgetValue(value: .number(200)))))
  }
}
