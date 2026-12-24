import XCTest

@testable import PushKitCore

/// The hub's own climate list (`Fixtures/controls-climate.json`: heating, off, a range, offline) through the real
/// decoder to what the cell draws, says and sends back (planning#1524).
final class ClimateControlsTests: XCTestCase {
  private let italy = Locale(identifier: "it_IT")
  private let us = Locale(identifier: "en_US")
  private let wj = "\u{2060}"
  private let credentials = ApiCredentials(
    endpoint: URL(string: "https://hub.example.com/prefix/")!, token: "DEVICE-TOKEN", expiresAt: nil)

  /// The fixture is the payload of a `list` answer; the envelope around it is the transport's.
  private func hubEntries() throws -> [CameraControls.Entry] {
    let payload = try Fixtures.json("controls-climate.json")
    let body = try JSONSerialization.data(withJSONObject: ["result": ["data": ["json": payload]]])
    return try XCTUnwrap(CameraControls.parseList(body))
  }

  private func hubChips(_ language: String) throws -> [ControlChip] {
    ControlChips.chips(from: try hubEntries(), preferredLanguages: [language])
  }

  private func line(_ chip: ControlChip, _ language: String) -> ThermalLine.Text? {
    chip.temperatureLine(locale: language == "it" ? italy : us, preferredLanguages: [language])
  }

  // MARK: the hub's four entries

  func testEveryEntryOfTheHubsListDecodes() throws {
    let entries = try hubEntries()
    XCTAssertEqual(entries.count, 4)
    let chips = try hubChips("it")
    XCTAssertEqual(
      chips.map(\.title), ["Living room thermostat", "Bedroom thermostat", "Studio thermostat", "Attic thermostat"])
    XCTAssertEqual(chips.map(\.deviceID), [61, 62, 63, 64])
    XCTAssertEqual(chips.map(\.family), ["climate", "climate", "climate", "climate"])
    XCTAssertEqual(chips.map(\.iconKey), ["thermometer", "thermometer", "thermometer", "thermometer"])
    XCTAssertEqual(chips.map(\.rawState), ["heat", "off", "heat_cool", "heat"])
    XCTAssertEqual(chips.map(\.isEnabled), [true, true, true, true])
    XCTAssertEqual(chips.map(\.isGuarded), [false, false, false, false])
    XCTAssertEqual(chips.map { ControlCategory.of($0.family) }, [.climate, .climate, .climate, .climate])
  }

  func testWhatEachEntryDrawsInItalian() throws {
    let chips = try hubChips("it")
    XCTAssertEqual(
      chips.map { line($0, "it")?.shown },
      ["20,9° → 21°", "17,3°", "22,1° → 19–\(wj)24,5°", nil])
    XCTAssertEqual(chips.map(\.actionLine), ["Spegni", "Accendi", "Spegni", "Spegni"])
    XCTAssertEqual(
      chips.map { line($0, "it")?.spoken },
      ["20,9°, impostato a 21°", "17,3°", "22,1°, impostato tra 19° e 24,5°", nil])
  }

  func testWhatEachEntryDrawsInEnglish() throws {
    let chips = try hubChips("en")
    XCTAssertEqual(
      chips.map { line($0, "en")?.shown },
      ["20.9° → 21°", "17.3°", "22.1° → 19–\(wj)24.5°", nil])
    XCTAssertEqual(chips.map(\.actionLine), ["Turn off", "Turn on", "Turn off", "Turn off"])
    XCTAssertEqual(
      chips.map { line($0, "en")?.spoken },
      ["20.9°, set to 21°", "17.3°", "22.1°, set between 19° and 24.5°", nil])
  }

  /// Offline: the hub sends no `thermal`, and keeps the last state and the control. The cell is today's two lines.
  func testTheOfflineEntryIsTodaysTwoLineCell() throws {
    let chip = try XCTUnwrap(try hubChips("it").last)
    XCTAssertNil(chip.thermal)
    XCTAssertNil(line(chip, "it"), "no temperature line: name and action only")
    XCTAssertEqual(chip.rawState, "heat", "the last state stays")
    XCTAssertEqual(chip.actionLine, "Spegni")
    XCTAssertEqual(chip.target, .device(id: 64, control: "climate.off"), "and so does the control")
  }

  // MARK: the words of the action

  private func verb(_ id: String, _ language: String, label: String = "Climate off") -> String {
    ControlChips.verbText(.init(kind: "toggle", actionID: id, label: label), [language])
  }

  func testTheOffIdsReadTurnOffInBothLanguages() {
    for id in ["climate.off", "waterHeater.off"] {
      XCTAssertEqual(verb(id, "it"), "Spegni", id)
      XCTAssertEqual(verb(id, "en"), "Turn off", id)
    }
  }

  func testTheModeIdsReadTurnOnInBothLanguages() {
    for id in ["climate.mode", "waterHeater.mode"] {
      XCTAssertEqual(verb(id, "it", label: "Turn on"), "Accendi", id)
      XCTAssertEqual(verb(id, "en", label: "Climate on"), "Turn on", id)
    }
  }

  func testAnIdThisBuildDoesNotKnowKeepsTheHubsLabel() {
    XCTAssertEqual(verb("climate.boost", "it", label: "Boost"), "Boost")
  }

  // MARK: the run

  /// The id goes back exactly as it came, and nothing else with it: the hub picks the mode to turn on in.
  func testARunSendsTheActionIdAsReceivedWithNoArgument() throws {
    let chips = try hubChips("it")
    for (chip, id) in zip(chips, ["climate.off", "climate.mode", "climate.off", "climate.off"]) {
      let target = try XCTUnwrap(chip.target)
      XCTAssertEqual(target, .device(id: try XCTUnwrap(chip.deviceID), control: id))
      let run = try XCTUnwrap(CameraControls.runRequest(credentials: credentials, deviceID: 101, target: target, unlocked: true))
      let sent = try XCTUnwrap(try JSONSerialization.jsonObject(with: try XCTUnwrap(run.httpBody)) as? [String: Any])
      let input = try XCTUnwrap(sent["json"] as? [String: Any])
      XCTAssertEqual(Set(input.keys), ["deviceId", "target", "unlocked"])
      let wire = try XCTUnwrap(input["target"] as? [String: Any])
      XCTAssertEqual(Set(wire.keys), ["kind", "deviceId", "control"], "no mode, no value, no argument")
      XCTAssertEqual(wire["kind"] as? String, "device")
      XCTAssertEqual(wire["deviceId"] as? Int, chip.deviceID)
      XCTAssertEqual(wire["control"] as? String, id)
    }
    for id in ["waterHeater.off", "waterHeater.mode"] {
      let run = try XCTUnwrap(
        CameraControls.runRequest(credentials: credentials, deviceID: 101, target: .device(id: 9, control: id), unlocked: false))
      let sent = try XCTUnwrap(try JSONSerialization.jsonObject(with: try XCTUnwrap(run.httpBody)) as? [String: Any])
      let wire = try XCTUnwrap((sent["json"] as? [String: Any])?["target"] as? [String: Any])
      XCTAssertEqual(wire["control"] as? String, id)
      XCTAssertEqual(wire.count, 3)
    }
  }

  // MARK: off, with no control

  /// A thermostat that is off and has no recorded mode to return to: the hub sends `control: null`.
  func testAnOffThermostatWithNoControlIsStateOnly() throws {
    let body = Data(
      """
      {"deviceId":101,"listedAt":1999900000,"version":"AbCd-_1234x","items":[{"kind":"device","deviceId":7,\
      "name":"Room 2","family":"climate","ik":"thermometer","state":{"known":true,"value":"off"},"control":null,\
      "thermal":{"current":20.9,"target":19,"targetRange":null,"unit":"°C"},"confirm":false,"guarded":false}]}
      """.utf8)
    let entries = try XCTUnwrap(CameraControls.parsePreview(body)).entries
    let chip = try XCTUnwrap(ControlChips.chips(from: entries, preferredLanguages: ["it"]).first)
    XCTAssertEqual(chip.title, "Room 2")
    XCTAssertEqual(line(chip, "it"), ThermalLine.Text(shown: "20,9°", spoken: "20,9°"))
    XCTAssertNil(chip.verb, "nothing to do")
    XCTAssertNil(chip.target, "and nothing to send")
    XCTAssertFalse(chip.isEnabled, "the cell is not a button: VoiceOver is told so")
    XCTAssertEqual(chip.actionLine, "Spento", "the state word a control-less device has always shown")
    XCTAssertFalse(ControlCategory.of(chip.family).isChipLit(state: chip.rawState))
  }

  // MARK: the family

  func testAWaterHeaterIsClimate() {
    XCTAssertEqual(ControlCategory.of("water-heater"), .climate)
    XCTAssertEqual(ControlCategory.of("climate"), .climate)
  }

  // MARK: the list version does not move with the toggle

  private func preview(control id: String, version: String? = "AbCd-_1234x", state: String = "heat") -> CameraControls.Preview {
    CameraControls.Preview(
      deviceID: 101,
      entries: [
        .device(
          .init(
            deviceID: 7, name: "Room 2", family: "climate", iconKey: "thermometer", state: state,
            control: .init(kind: "toggle", actionID: id, label: "x"), confirm: false, guarded: false,
            thermal: .init(current: 20.9, target: 19, targetRange: nil, unit: "°C")))
      ], listedAt: Date(timeIntervalSince1970: 1), version: version)
  }

  /// The hub's version is the same for `climate.off` and `climate.mode`: the stored list is replaced on what it holds.
  func testAnAnswerWithTheSameVersionAndAnotherActionIsStoredAgain() {
    let stored = preview(control: "climate.off").stateFree
    let turnedOff = preview(control: "climate.mode", state: "off")
    XCTAssertTrue(ControlsCacheStore.shouldStore(turnedOff, storedVersion: stored.version, storedEntries: stored.entries))
    XCTAssertTrue(ControlsCacheStore.shouldStore(turnedOff, storedVersion: "other-version", storedEntries: stored.entries))
    XCTAssertTrue(ControlsCacheStore.shouldStore(turnedOff, storedVersion: nil, storedEntries: nil))
  }

  func testOnlyTemperaturesOrStateMovingIsNotAWrite() {
    let stored = preview(control: "climate.off").stateFree
    let warmer = CameraControls.Preview(
      deviceID: 101,
      entries: [
        .device(
          .init(
            deviceID: 7, name: "Room 2", family: "climate", iconKey: "thermometer", state: "heat_cool",
            control: .init(kind: "toggle", actionID: "climate.off", label: "x"), confirm: false, guarded: false,
            thermal: .init(current: 23, target: 21, targetRange: nil, unit: "°C")))
      ], listedAt: Date(timeIntervalSince1970: 9), version: "AbCd-_1234x")
    XCTAssertFalse(
      ControlsCacheStore.shouldStore(warmer, storedVersion: stored.version, storedEntries: stored.entries),
      "the cache holds neither: no write per poll")
    XCTAssertFalse(
      ControlsCacheStore.shouldStore(preview(control: "climate.mode", version: nil), storedVersion: nil, storedEntries: nil),
      "a list without a version is never stored")
  }

  func testTheStoredListOfAVersionIsReplacedInPlace() {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent("climate-\(UUID().uuidString)")
    addTeardownBlock { try? FileManager.default.removeItem(at: directory) }
    let cache = ControlsPreviewCache(directory: directory)
    cache.write(preview(control: "climate.off"), readAt: Date())
    cache.write(preview(control: "climate.mode", state: "off"), readAt: Date())
    guard case .device(let read)? = cache.read(deviceID: 101, version: "AbCd-_1234x")?.entries.first else { return XCTFail("cached") }
    XCTAssertEqual(read.control?.actionID, "climate.mode")
  }
}
