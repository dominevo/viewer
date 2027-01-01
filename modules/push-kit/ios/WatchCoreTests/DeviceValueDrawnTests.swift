import XCTest

@testable import PushKitCore
@testable import WatchCore

/// A value the person CHOSE is drawn in every cell (planning#1640): the narrow row of a device with a stepper and the square
/// cell draw no value of their own, so two cells of one device ticked for two values looked the same. An automatic cell draws
/// exactly what it drew.
final class DeviceValueDrawnTests: XCTestCase {
  private static let medium = CGSize(width: 338, height: 158)
  private let humidity = "measurement:humidity"

  private func plan(_ format: DevicesGridFormat) -> LevelWidgetPlan {
    LevelWidgetPlan.make(kind: .grid, format: format, size: .medium, frame: Self.medium, devices: 4)
  }

  private func nodes(_ draw: WidgetDraw) -> [WidgetDraw] {
    switch draw {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [draw] + children.flatMap(nodes)
    case .button(_, _, let face): return [draw] + nodes(face)
    case .slot(_, let inner): return [draw] + nodes(inner)
    default: return [draw]
    }
  }

  private func texts(_ draw: WidgetDraw) -> [(text: String, lines: Int)] {
    nodes(draw).compactMap { if case .text(let text, _, _, _, let lines, _, _) = $0 { return (text, lines) } else { return nil } }
  }

  private func draw(_ device: LevelDevice, _ format: DevicesGridFormat) throws -> WidgetDraw {
    try XCTUnwrap(LevelInterpreter.cells(plan(format), devices: [device], locale: Locale(identifier: "en_US"), languages: ["en"]).first).draw
  }

  /// The thermostat of the fixtures, its tile answering `value`, as a cell of the person's own value (`own`) or an automatic one.
  private func thermostat(_ value: String, own: String?, valueLabel: String? = nil) throws -> LevelDevice {
    let read = try LevelInterpreterTests.device("climate") { tile in
      tile["value"] = ["key": "vocab:test.value", "params": [String: Any](), "text": value]
    }
    return LevelDevice(
      design: read.design, tile: read.tile, values: read.values, commands: read.commands, controls: read.controls, label: "Thermostat",
      slot: "hub-a", ownValue: own, valueLabel: valueLabel)
  }

  func testANarrowRowWithAStepperSaysTheChosenValueWhereTheStateWordWas() throws {
    let chosen = texts(try draw(try thermostat("48%", own: humidity), .narrow)).map(\.text)
    XCTAssertTrue(chosen.contains("48%"), "\(chosen)")
    XCTAssertFalse(chosen.contains("Heating"), "the narrow row has room for one word beside the stepper: \(chosen)")
  }

  func testASquareCellSaysTheChosenValueUnderItsNameOnOneLine() throws {
    let chosen = texts(try draw(try thermostat("48%", own: humidity), .squares))
    XCTAssertEqual(chosen.map(\.text), ["Thermostat", "48%"])
    XCTAssertEqual(chosen.map(\.lines), [1, 1], "the name gives its second line to the value: the icons of a row stay level")
  }

  func testAnAutomaticCellDrawsWhatItDrew() throws {
    let automatic = try thermostat("20.5°", own: nil)
    XCTAssertEqual(texts(try draw(automatic, .narrow)).map(\.text), ["Thermostat", "Heating"])
    let square = texts(try draw(automatic, .squares))
    XCTAssertEqual(square.map(\.text), ["Thermostat"])
    XCTAssertEqual(square.map(\.lines), [2])
  }

  func testAChosenValueTheTileDidNotAnswerDrawsAsAutomatic() throws {
    let read = try LevelInterpreterTests.device("climate") { tile in tile["value"] = NSNull() }
    let device = LevelDevice(
      design: read.design, tile: read.tile, commands: read.commands, controls: read.controls, label: "Thermostat", ownValue: humidity)
    XCTAssertEqual(texts(try draw(device, .narrow)).map(\.text), ["Thermostat", "Heating"])
    XCTAssertEqual(texts(try draw(device, .squares)).map(\.lines), [2])
  }

  func testTheValueLabelLeadsTheNameInEveryCell() throws {
    let device = try thermostat("48%", own: humidity, valueLabel: "Humidity")
    XCTAssertEqual(device.name, "Humidity · Thermostat")
    for format in DevicesGridFormat.allCases {
      XCTAssertEqual(texts(try draw(device, format)).first?.text, "Humidity · Thermostat", "\(format)")
    }
    XCTAssertEqual(try thermostat("48%", own: humidity).name, "Thermostat")
    XCTAssertEqual(device.labelled("Hall").name, "Humidity · Hall")
  }

  // MARK: which cells are labelled

  private final class Tiles: WidgetTilesSource, @unchecked Sendable {
    func tiles(deviceIds: [Int]) async -> [WatchTile] { await tiles(deviceIds: deviceIds, choices: [:]) }
    func tiles(deviceIds: [Int], choices: [Int: String]) async -> [WatchTile] {
      deviceIds.compactMap { id in
        WatchTilesWire.decodeTile([
          "v": 1, "ref": ["kind": "device", "deviceId": id], "authority": id, "kind": "climate", "name": "Thermostat \(id)", "tone": "muted",
          "stateText": ["key": "s", "params": [String: Any](), "text": "Heating"],
          "value": ["key": "v", "params": [String: Any](), "text": choices[id] ?? "automatic"], "guarded": false, "primaryGated": false,
          "secondary": [Any](),
        ] as [String: Any])
      }
    }
  }

  private struct NoValues: WidgetValueSource {
    func values(for sources: [WidgetSource]) async -> [WidgetValue] { sources.map { _ in WidgetValue(value: .number(0)) } }
  }

  private func design(_ id: Int, ownValue: String?) throws -> LevelDesign {
    let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("Tests/Fixtures/levels/light.json")
    let root = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
    let entry: [String: Any] = [
      "unchanged": false, "deviceId": id, "designVersion": "v1", "design": root["design"] as Any, "commands": root["commands"] as Any,
      "controls": root["controls"] as Any,
    ]
    return try XCTUnwrap(LevelDesignsWire.whole(entry, id: id, version: "v1")).valued(ownValue)
  }

  private func entry(_ device: Int, _ key: String?) -> String {
    DeviceValuePick(pick: DevicePick(slot: "hub-a", deviceId: device), valueKey: key).id
  }

  func testTheCellsCarryTheLabelTheHubGaveEachTickedValue() {
    let target = "control:setSetpoint"
    let plan = DeviceValueCells.cells(
      picks: ["hub-a:1", "hub-a:2"], values: [entry(1, humidity), entry(1, target), entry(2, nil)],
      labels: [entry(1, humidity): "Humidity", entry(2, nil): "never of an automatic cell"])
    XCTAssertEqual(plan.cells.map(\.label), ["Humidity", nil, nil])
  }

  func testOnlyACellOfADeviceDrawnMoreThanOnceIsNamedAfterItsValue() async throws {
    let target = "control:setSetpoint"
    let cells = DeviceValueCells.cells(
      picks: ["hub-a:1", "hub-a:2"], values: [entry(1, nil), entry(1, humidity), entry(1, target), entry(2, humidity)],
      labels: [entry(1, humidity): "Humidity", entry(2, humidity): "Humidity"]
    ).cells
    let devices = await LevelDevicesRead.read(
      cells: cells, signedInSlot: "hub-a", tiles: Tiles(), values: NoValues(),
      designs: { ids, _, values in
        Dictionary(uniqueKeysWithValues: ids.compactMap { id in (try? self.design(id, ownValue: values[id])).map { (id, $0) } })
      }, log: nil)
    XCTAssertEqual(devices.map(\.ownValue), [nil, humidity, target, humidity])
    XCTAssertEqual(
      devices.map(\.valueLabel), [nil, "Humidity", nil, nil],
      "the automatic cell keeps its name, a value the hub did not name has none to show, a device drawn once needs none")
  }
}
