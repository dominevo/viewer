import Foundation
import Testing

@testable import PushKitCore

// Composite devices in the three Devices widgets (planning#1418). Nothing here is keyed on a device type: a device is
// composite when the app's catalogue lists at least two DIFFERENT measured quantities for it (what the tile does not already
// show as its state or its controls), and every composite lays them out the same way. Three kinds are used on purpose: a
// station (five quantities from one capability), a climate device (temperature, setpoint and humidity from two
// capabilities) and an energy meter (power and energy). A dimmable light, a plug with power, a thermostat and a vacuum
// are NOT composite: their values are the tile's own state and controls.

private let locale = Locale(identifier: "en_US")
private let en = ["en"]
private let slot = "ab12"

private struct Composite {
  let id: Int
  let name: String
  let icon: String
  let values: [(cap: String, path: String, label: String, reading: WidgetValue?)]
  /// The measured quantity the hub declares per path; a path not listed measures nothing.
  var quantities: [String: String] = [:]

  var options: [DeviceValueOption] {
    values.map {
      DeviceValueOption(id: "\($0.cap)|\($0.path)", cap: $0.cap, path: $0.path, label: $0.label, quantity: quantities[$0.path])
    }
  }
}

private func number(_ value: Double, _ unit: String?) -> WidgetValue {
  WidgetValue(value: .number(value), display: WidgetValueDisplay(unit: unit, precision: 0))
}

private let station = Composite(
  id: 9101, name: "Weather station", icon: "cloud-sun",
  values: [
    ("sensor", "temperature", "Temperature", number(21, "°")), ("sensor", "humidity", "Humidity", number(64, "%")),
    ("sensor", "wind", "Wind", number(12, "km/h")), ("sensor", "rain", "Rain", number(2, "mm")),
    ("sensor", "light", "Light", number(430, "lx")),
  ],
  quantities: ["temperature": "temperature", "humidity": "humidity", "wind": "speed", "rain": "precipitation", "light": "illuminance"])
/// Values from two capabilities, in the hub's order: the order is the catalogue's, not alphabetical and not per capability.
private let climate = Composite(
  id: 9102, name: "Living climate", icon: "thermometer",
  values: [
    ("thermostat", "current", "Temperature", number(20, "°")), ("thermostat", "target", "Setpoint", number(22, "°")),
    ("humidity-sensor", "value", "Humidity", number(48, "%")),
  ],
  quantities: ["current": "temperature", "target": "temperature", "value": "humidity"])
private let meter = Composite(
  id: 9103, name: "Hall meter", icon: "bot",
  values: [("meter", "power", "Power", number(120, "W")), ("meter", "energy", "Energy", number(4, "kWh"))],
  quantities: ["power": "power", "energy": "energy"])
/// A state word and one battery level: the tile shows the state, so there is one measurement. Never composite.
private let vacuum = Composite(
  id: 9107, name: "Hall vacuum", icon: "bot",
  values: [("vacuum", "state", "State", WidgetValue(value: .text("docked"))), ("battery", "level", "Battery", number(87, "%"))],
  quantities: ["level": "ratio"])
/// One measurement: what the tile already shows. Never composite.
private let lamp = Composite(
  id: 9104, name: "Desk lamp", icon: "lightbulb", values: [("sensor", "lux", "Light", number(300, "lx"))], quantities: ["lux": "illuminance"])
/// On/off and a brightness: the tile's state and its stepper, no measurement at all.
private let dimmable = Composite(
  id: 9108, name: "Desk dimmer", icon: "lightbulb",
  values: [("switch", "on", "On", WidgetValue(value: .flag(true))), ("brightness", "level", "Brightness", number(60, "%"))])
/// Switch state and one power reading.
private let plug = Composite(
  id: 9109, name: "Tv plug", icon: "lightbulb",
  values: [("switch", "on", "On", WidgetValue(value: .flag(true))), ("power-meter", "power", "Power", number(40, "W"))],
  quantities: ["power": "power"])
/// Current temperature and a setpoint: two values, ONE quantity.
private let thermostat = Composite(
  id: 9110, name: "Hall thermostat", icon: "thermometer",
  values: [("climate", "currentTemp", "Temperature", number(20, "°")), ("climate", "target", "Setpoint", number(22, "°"))],
  quantities: ["currentTemp": "temperature", "target": "temperature"])

private struct Fixture: WidgetValueSource {
  let devices: [Composite]

  func values(for sources: [WidgetSource]) async -> [WidgetValue] {
    sources.map { source in
      devices.first { $0.id == source.deviceId }?.values.first { $0.cap == source.cap && $0.path == source.path }?.reading
        ?? WidgetValue(value: nil, reason: .noValue)
    }
  }
}

private func catalog(_ devices: [Composite]) -> DeviceValueCatalogFile {
  DeviceValueCatalogFile(slot: slot, devices: Dictionary(uniqueKeysWithValues: devices.map { (String($0.id), $0.options) }))
}

private func log() -> (PushKitLogStore, PushKitLog) {
  let dir = FileManager.default.temporaryDirectory.appendingPathComponent("device-values-\(UUID().uuidString)")
  let store = PushKitLogStore(directory: dir, maxEntries: 50, flushInterval: 60)
  return (store, PushKitLog(subsystem: "test", source: "widget", store: store))
}

private func tileItem(_ device: Composite) -> WidgetItem {
  [
    "name": .text(device.name), "stateText": .text("Idle"), "icon": .text(device.icon), "tone": .ink(.primary),
    "extended": .flag(true), "guarded": .flag(false), "runnable": .flag(false),
  ]
}

private func texts(_ draw: WidgetDraw) -> [String] {
  switch draw {
  case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.flatMap(texts)
  case .slot(_, let child), .button(_, _, let child): return texts(child)
  case .text(let text, _, _, _, _, _): return [text]
  default: return []
  }
}

private func icons(_ draw: WidgetDraw) -> [String] {
  switch draw {
  case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.flatMap(icons)
  case .slot(_, let child), .button(_, _, let child): return icons(child)
  case .icon(let key, _, _): return [key]
  default: return []
  }
}

/// What the widget draws for `devices` through the real read path: the catalogue, the value source, the preset.
private func drawn(
  _ kind: DevicesWidgetKind, _ size: WidgetSizeClass, _ devices: [Composite], catalog file: DeviceValueCatalogFile? = nil
) async throws -> WidgetDraw {
  let ids = devices.map(\.id)
  let plain = WidgetDevicesOptions(deviceIds: ids, density: .extended)
  let rows = await DeviceValueRows.collect(
    deviceIds: ids, kind: kind, size: size, options: plain, slot: slot, catalog: file ?? catalog(devices),
    source: Fixture(devices: devices), log: nil)
  let options = WidgetDevicesOptions(deviceIds: ids, density: .extended, compositeValues: !rows.isEmpty)
  let design = try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(WidgetDevicesPresets.document(kind: kind, options: options).utf8))
  let items = devices.map { device -> WidgetItem in
    let item = tileItem(device)
    guard !rows.isEmpty else { return item }
    return rows[device.id].map { DeviceValueRows.apply($0, to: item) } ?? DeviceValueRows.plain(item)
  }
  let data = WidgetData(records: ["hint": ["empty": .text("Choose devices")]], collections: ["d.items": items])
  return WidgetInterpreter(design: design, data: data, locale: locale, languages: en).draw(size)
}

@Suite("Composite device values")
struct DeviceValueCatalogTests {
  // MARK: The catalogue

  @Test("a catalogue is offered only under the hub it was written for")
  func slotGate() throws {
    let file = catalog([station])
    #expect(file.options(slot: slot, deviceId: station.id)?.count == 5)
    #expect(file.options(slot: "other", deviceId: station.id) == nil)
    #expect(file.options(slot: nil, deviceId: station.id) == nil)
    #expect(file.options(slot: slot, deviceId: 1) == nil)
    let decoded = DeviceValueCatalogFile.decode(try JSONEncoder().encode(file))
    #expect(decoded == file)
    #expect(DeviceValueCatalogFile.decode(Data("nope".utf8)) == nil)
  }

  @Test("a device is composite from two different measured quantities, whatever it is")
  func compositeIsGeneric() {
    let file = catalog([station, climate, meter, lamp])
    for device in [station, climate, meter] {
      #expect(DeviceValueRows.composite(deviceId: device.id, slot: slot, catalog: file, log: nil)?.map(\.id) == device.options.map(\.id))
    }
    #expect(DeviceValueRows.composite(deviceId: lamp.id, slot: slot, catalog: file, log: nil) == nil)
  }

  @Test("a dimmable light, a plug with power, a thermostat and a vacuum keep their tile", arguments: [dimmable, plug, thermostat, vacuum])
  fileprivate func notComposite(device: Composite) async throws {
    #expect(DeviceValueRows.composite(deviceId: device.id, slot: slot, catalog: catalog([device]), log: nil) == nil)
    let draw = try await drawn(.single, .medium, [device])
    #expect(texts(draw).contains(device.name))
    #expect(!texts(draw).contains { device.values.map(\.label).contains($0) }, "no value rows: the tile draws its own state and controls")
  }

  @Test("a missing catalogue keeps the tile and logs the device id once")
  func missingCatalogueIsLogged() async throws {
    let (store, logger) = log()
    let ids = [9191, 9192]
    for _ in 0..<2 {
      for id in ids { #expect(DeviceValueRows.composite(deviceId: id, slot: slot, catalog: DeviceValueCatalogFile(), log: logger) == nil) }
    }
    let lines = store.readLogs(source: "widget")
    #expect(lines.count == 2, "one line per device, however often the widget is rebuilt")
    #expect(Set(lines.compactMap { $0.metadata?["deviceId"] }) == ["9191", "9192"])
    #expect(lines.allSatisfy { $0.metadata?["reason"] == "no-catalog" })
    // Nothing composite: the Device widget draws exactly its tile.
    let draw = try await drawn(.single, .small, [lamp], catalog: DeviceValueCatalogFile())
    #expect(texts(draw).contains("Desk lamp"))
    #expect(!texts(draw).contains("Light"))
  }

  // MARK: Reading

  @Test("the rows follow the hub's order across capabilities, and an unreadable value is skipped, never drawn as zero")
  func rowsInOrder() async {
    let broken = Composite(
      id: 9105, name: "Cellar station", icon: "cloud-sun",
      values: [
        ("sensor", "a", "First", nil), ("sensor", "b", "Second", number(5, "%")), ("other", "c", "Third", number(7, "°")),
        ("sensor", "d", "Fourth", WidgetValue(value: nil, reason: .readFailed)), ("sensor", "e", "Fifth", number(9, "mm")),
      ])
    let rows = await DeviceValueRows.rows(
      deviceId: broken.id, options: broken.options, limit: 6, source: Fixture(devices: [broken]), log: nil, languages: en, locale: locale)
    #expect(rows.map(\.label) == ["Second", "Third", "Fifth"])
    #expect(rows.allSatisfy { $0.reading != "0" && $0.reading != WidgetFormatter.dash })
  }

  @Test("nothing readable logs the device id and keeps the tile")
  func nothingReadable() async {
    let (store, logger) = log()
    let dead = Composite(id: 9193, name: "Dead", icon: "cloud-sun", values: [("a", "x", "One", nil), ("a", "y", "Two", nil)])
    let rows = await DeviceValueRows.rows(deviceId: dead.id, options: dead.options, limit: 3, source: Fixture(devices: [dead]), log: logger)
    #expect(rows.isEmpty)
    let line = store.readLogs(source: "widget").first
    #expect(line?.metadata?["deviceId"] == "9193")
  }

  @Test("a state value is said in words and the catalogue's unit fills in when the read names none")
  func readings() async {
    let bare = Composite(
      id: 9106, name: "Pool", icon: "cloud-sun",
      values: [("c", "ph", "Level", WidgetValue(value: .number(7.2))), ("c", "state", "Pump", WidgetValue(value: .text("on")))])
    let withUnit = [
      DeviceValueOption(id: "c|ph", cap: "c", path: "ph", label: "Level", unit: "pH"),
      DeviceValueOption(id: "c|state", cap: "c", path: "state", label: "Pump"),
    ]
    let rows = await DeviceValueRows.rows(
      deviceId: bare.id, options: withUnit, limit: 3, source: Fixture(devices: [bare]), log: nil, languages: en, locale: locale)
    #expect(rows.first?.reading.contains("7.2") == true)
    #expect(rows.first?.reading.contains("pH") == true)
    #expect(rows.last?.reading == WidgetText.state("on", preferredLanguages: en))
  }

  // MARK: The Device widget

  @Test("the Device widget lays out as many values as fit: 3 on small, up to 6 on medium", arguments: [
    (WidgetSizeClass.small, 3), (.medium, 5),
  ])
  func deviceWidgetStation(size: WidgetSizeClass, expected: Int) async throws {
    let draw = try await drawn(.single, size, [station])
    let shown = texts(draw)
    let labels = station.values.map(\.label).filter(shown.contains)
    #expect(labels == Array(station.values.map(\.label).prefix(expected)), "values in the hub's order, as many as fit")
    #expect(shown.contains("Weather station"))
    #expect(icons(draw) == ["cloud-sun"], "the device's own catalogue icon key, never a chosen symbol")
  }

  @Test("the large Device draws every value of a composite, in the hub's order")
  func largeShowsEveryValue() async throws {
    let draw = try await drawn(.single, .large, [station])
    #expect(station.values.map(\.label).filter(texts(draw).contains) == station.values.map(\.label))
    #expect(icons(draw) == ["cloud-sun"])
  }

  @Test("the large Device draws every control the tile carries, not two")
  func largeShowsEveryControl() throws {
    func buttons(_ id: String) -> WidgetControl {
      .buttons([WidgetControlButton(id: id, icon: nil, label: id, command: nil)])
    }
    var item = tileItem(vacuum)
    item["controls"] = .controls([buttons("a"), buttons("b"), buttons("c"), buttons("d")])
    let options = WidgetDevicesOptions(deviceIds: [vacuum.id], density: .extended)
    let design = try JSONDecoder.widget().decode(
      WidgetDesign.self, from: Data(WidgetDevicesPresets.document(kind: .single, options: options).utf8))
    let data = WidgetData(records: [:], collections: ["d.items": [item]])
    let draw = WidgetInterpreter(design: design, data: data, locale: locale, languages: en).draw(.large)
    func controlCount(_ draw: WidgetDraw) -> Int {
      switch draw {
      case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.map(controlCount).reduce(0, +)
      case .slot(_, let child), .button(_, _, let child): return controlCount(child)
      case .controls(let controls, _, _, _): return controls.count
      default: return 0
      }
    }
    #expect(controlCount(draw) == 4)
    #expect(WidgetDevicesPresets.design(kind: .single, options: options).families == [.small, .medium, .large])
  }

  @Test("every composite kind lays out by the same rule", arguments: [(station, 5), (climate, 3), (meter, 2)])
  fileprivate func deviceWidgetAnyKind(device: Composite, expected: Int) async throws {
    let draw = try await drawn(.single, .medium, [device])
    #expect(device.values.map(\.label).filter(texts(draw).contains).count == expected)
    #expect(icons(draw) == [device.icon])
  }

  // MARK: The list

  @Test("a list row draws all of a composite's values after its name, separated by a middle dot")
  func listRow() async throws {
    let draw = try await drawn(.list, .medium, [climate, lamp])
    let shown = texts(draw)
    let line = try #require(shown.first { $0.contains(" · ") })
    #expect(line.components(separatedBy: " · ").count == 3)
    #expect(line.contains("48"), "the value of the second capability is in the line")
    #expect(shown.contains("Idle"), "a device with one value keeps its state line")
    #expect(shown.contains("Living climate"))
  }

  // MARK: The large Device

  @Test("the large Device shows the readings of a device that is not composite, the medium one keeps its tile")
  func largeShowsEveryReading() async throws {
    let large = texts(try await drawn(.single, .large, [vacuum]))
    #expect(large.contains("Battery") && large.contains { $0.contains("87") }, "a reading the tile carries is a row")
    let medium = texts(try await drawn(.single, .medium, [vacuum]))
    #expect(!medium.contains("Battery"))
  }

  // MARK: The grid

  @Test("a grid cell draws every reading in a second line, under the state the tile draws")
  func gridCell() async throws {
    let draw = try await drawn(.grid, .medium, [meter, lamp])
    let shown = texts(draw)
    let line = try #require(shown.first { $0.contains("kWh") })
    #expect(line.hasPrefix("120"), "the first reading is not the tile's state, so it is not dropped")
    #expect(shown.contains("Idle"), "the cell keeps the tile's own state")
  }

  @Test("a reading is left out of the cell's line only when the tile already shows it")
  func gridLineDropsWhatTheTileShows() {
    let rows = [DeviceValueRow(label: "Power", reading: "120 W"), DeviceValueRow(label: "Energy", reading: "4 kWh")]
    func line(_ item: WidgetItem) -> String? {
      if case .text(let text)? = DeviceValueRows.apply(rows, to: item)["valueLine"] { return text }
      return nil
    }
    #expect(line(["stateText": .text("Idle")]) == "120 W · 4 kWh")
    #expect(line(["stateText": .text("120 W")]) == "4 kWh", "the shown reading goes, wherever it sits")
    #expect(line(["stateText": .text("4 kWh")]) == "120 W", "a state that is not the first reading drops the right one")
    #expect(line(["stateText": .text("Idle"), "value": .text("4 kWh")]) == "120 W")
  }

  @Test("a grid cell with several values joins them")
  func gridLineJoins() async throws {
    let line = try #require(texts(try await drawn(.grid, .medium, [station])).first { $0.contains(" · ") })
    #expect(line.hasPrefix("21°"))
    #expect(line.contains("64%"))
  }

  @Test("at most four values ride a list row and a grid cell")
  func inlineLimit() async throws {
    let row = try #require(texts(try await drawn(.list, .medium, [station])).first { $0.contains(" · ") })
    #expect(row.components(separatedBy: " · ").count == 4)
    let cell = try #require(texts(try await drawn(.grid, .medium, [station])).first { $0.contains(" · ") })
    #expect(cell.components(separatedBy: " · ").count == 4)
  }

  // MARK: Unchanged

  @Test("with no composite device every widget draws exactly its tile layout", arguments: DevicesWidgetKind.allCases)
  func unchanged(kind: DevicesWidgetKind) async throws {
    let size: WidgetSizeClass = .medium
    let before = try await drawn(kind, size, [lamp], catalog: DeviceValueCatalogFile())
    let design = try JSONDecoder.widget().decode(
      WidgetDesign.self,
      from: Data(WidgetDevicesPresets.document(kind: kind, options: WidgetDevicesOptions(deviceIds: [lamp.id], density: .extended)).utf8))
    let data = WidgetData(records: ["hint": ["empty": .text("Choose devices")]], collections: ["d.items": [tileItem(lamp)]])
    #expect(before == WidgetInterpreter(design: design, data: data, locale: locale, languages: en).draw(size))
    #expect(!texts(before).contains(" · "))
  }

  @Test("a flag-free preset document is the one that shipped")
  func documentIsStable() {
    for kind in DevicesWidgetKind.allCases {
      let off = WidgetDevicesPresets.document(kind: kind, options: WidgetDevicesOptions(deviceIds: [1, 2], density: .extended))
      let on = WidgetDevicesPresets.document(kind: kind, options: WidgetDevicesOptions(deviceIds: [1, 2], density: .extended, compositeValues: true))
      #expect(off != on)
      #expect(!off.contains("valueLine") && !off.contains("$.line") && !off.contains("$.values"))
    }
  }
}
