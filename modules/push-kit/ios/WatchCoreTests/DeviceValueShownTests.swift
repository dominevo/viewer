import XCTest

@testable import PushKitCore
@testable import WatchCore

/// "Values shown" of a Devices widget (planning#1640): which cells the ticked entries come to, what each read and each run
/// says to the hub about the value a cell was drawn with, and that a design read for one value is never drawn for another.
final class DeviceValueShownTests: XCTestCase {
  private let temperature = "measurement:temperature"
  private let humidity = "measurement:humidity"

  private func entry(_ device: Int, _ key: String?, slot: String = "hub-a") -> String {
    DeviceValuePick(pick: DevicePick(slot: slot, deviceId: device), valueKey: key).id
  }

  // MARK: The entry id

  func testAnEntryIdCarriesThePickAndTheKeyAndReadsBack() {
    let id = entry(7, temperature, slot: "hub:with:colons")
    XCTAssertEqual(DeviceValuePick(id: id), DeviceValuePick(pick: DevicePick(slot: "hub:with:colons", deviceId: 7), valueKey: temperature))
    XCTAssertEqual(DeviceValuePick(id: entry(7, nil))?.valueKey, nil)
    XCTAssertNil(DeviceValuePick(id: "hub-a:7"), "a device pick is not a value entry")
    XCTAssertNil(DeviceValuePick(id: "nonsense"))
  }

  // MARK: Cells

  func testNothingTickedIsOneAutomaticCellPerDevice() {
    let plan = DeviceValueCells.cells(picks: ["hub-a:1", "hub-a:2"], values: [])
    XCTAssertEqual(plan.cells, [DeviceCellAsk(pick: "hub-a:1", valueKey: nil), DeviceCellAsk(pick: "hub-a:2", valueKey: nil)])
    XCTAssertEqual(plan.orphaned, 0)
  }

  func testTwoValuesOfOneDeviceAreTwoCellsInTheOrderOfTheDevices() {
    let plan = DeviceValueCells.cells(
      picks: ["hub-a:1", "hub-a:2"], values: [entry(2, humidity), entry(1, temperature), entry(2, temperature), entry(2, humidity)])
    XCTAssertEqual(
      plan.cells,
      [
        DeviceCellAsk(pick: "hub-a:1", valueKey: temperature), DeviceCellAsk(pick: "hub-a:2", valueKey: humidity),
        DeviceCellAsk(pick: "hub-a:2", valueKey: temperature),
      ])
  }

  func testAutomaticTickedNextToAValueKeepsBoth() {
    let plan = DeviceValueCells.cells(picks: ["hub-a:1"], values: [entry(1, nil), entry(1, humidity)])
    XCTAssertEqual(plan.cells.map(\.valueKey), [nil, humidity])
  }

  func testAnEntryOfADeviceNoLongerPickedOrOfAnotherHubIsCountedAndDrawsNothing() {
    let plan = DeviceValueCells.cells(picks: ["hub-a:1"], values: [entry(9, humidity), entry(1, humidity, slot: "hub-b"), "rubbish"])
    XCTAssertEqual(plan.cells, [DeviceCellAsk(pick: "hub-a:1", valueKey: nil)])
    XCTAssertEqual(plan.orphaned, 3)
  }

  func testRoundsNeverHoldOneDeviceTwice() {
    let cells = [
      DeviceCellAsk(pick: "hub-a:1", valueKey: nil), DeviceCellAsk(pick: "hub-a:1", valueKey: humidity),
      DeviceCellAsk(pick: "hub-a:2", valueKey: nil), DeviceCellAsk(pick: "hub-a:1", valueKey: temperature),
    ]
    XCTAssertEqual(DeviceValueCells.rounds(cells), [[0, 2], [1], [3]])
  }

  // MARK: The wire

  private func input(_ request: URLRequest?) throws -> [String: Any] {
    let url = try XCTUnwrap(request?.url)
    let raw = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "input" }?.value)
    let root = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [String: Any])
    return try XCTUnwrap(root["json"] as? [String: Any])
  }

  private func body(_ request: URLRequest?) throws -> [String: Any] {
    let root = try XCTUnwrap(try JSONSerialization.jsonObject(with: try XCTUnwrap(request?.httpBody)) as? [String: Any])
    return try XCTUnwrap(root["json"] as? [String: Any])
  }

  private let hub = URL(string: "https://hub.invalid")!

  func testGetTilesCarriesOnlyTheChoicesOfTheDevicesAskedAndNoneWhenNothingIsChosen() throws {
    let plain = try input(WatchTilesWire.batchRequest(hub: hub, token: "t", deviceIds: [1, 2], locale: "en", ifChangedSince: nil))
    XCTAssertNil(plain["choices"])
    let chosen = try input(
      WatchTilesWire.batchRequest(
        hub: hub, token: "t", deviceIds: [1, 2], locale: "en", ifChangedSince: nil, choices: [2: humidity, 9: temperature]))
    let entries = try XCTUnwrap(chosen["choices"] as? [[String: Any]])
    XCTAssertEqual(entries.count, 1)
    XCTAssertEqual(entries[0]["deviceId"] as? Int, 2)
    XCTAssertEqual((entries[0]["choice"] as? [String: String]), ["primaryValue": humidity])
  }

  func testGetDeviceDesignsCarriesTheChoices() throws {
    let asked = try input(
      LevelDesignsWire.request(hub: hub, token: "t", deviceIds: [4], known: [:], locale: "en", choices: [4: humidity]))
    let entries = try XCTUnwrap(asked["choices"] as? [[String: Any]])
    XCTAssertEqual(entries.first?["deviceId"] as? Int, 4)
    XCTAssertEqual(entries.first?["choice"] as? [String: String], ["primaryValue": humidity])
  }

  func testTheOptionsOfADeviceDecodeWithTheirLabelsAndWhatEachReadsNow() throws {
    let json = """
      {"result":{"data":{"json":{"deviceId":4,"stored":null,"stale":[],"controls":[],
       "values":[{"key":"measurement:temperature","label":{"key":"a","params":{},"text":"Temperature"},"display":{"key":"b","params":{},"text":"21.5 °C"}},
                 {"key":"measurement:humidity","label":{"key":"c","params":{},"text":"Humidity"},"display":null},
                 {"key":"","label":{"key":"d","params":{},"text":"Nameless"},"display":null}],
       "automatic":{"value":{"key":"measurement:temperature","label":{"key":"a","params":{},"text":"Temperature"},"display":null},
                    "primaryControl":null,"secondaryControls":[]}}}}}
      """
    let options = try XCTUnwrap(DeviceValueOptionsWire.decode(status: 200, data: Data(json.utf8)))
    XCTAssertEqual(options.deviceId, 4)
    XCTAssertEqual(options.values.map(\.key), [temperature, humidity], "an option with no key cannot be sent back: it is not offered")
    XCTAssertEqual(options.values.map(\.label), ["Temperature", "Humidity"])
    XCTAssertEqual(options.values.map(\.display), ["21.5 °C", nil])
    XCTAssertEqual(options.automatic, "Temperature")
    XCTAssertNil(DeviceValueOptionsWire.decode(status: 403, data: Data(json.utf8)))
    XCTAssertNil(DeviceValueOptionsWire.decode(status: 200, data: Data(#"{"result":{"data":{"json":null}}}"#.utf8)), "not visible: no options")
  }

  // MARK: A command remembers the value its tile was drawn with

  func testACommandKeepsItsValueThroughEveryCopyAndThroughTheIntentString() throws {
    let command = WidgetCommand(ref: .device(3), action: "turnOn").valuing(humidity)
    for copy in [command.stamped(slot: "hub-a"), command.choosing(8), command.asking("unlock"), command.guarding(true)] {
      XCTAssertEqual(copy.ownValue, humidity)
    }
    XCTAssertEqual(WidgetCommand(json: try XCTUnwrap(command.json))?.ownValue, humidity)
    XCTAssertNil(WidgetCommand(json: #"{"ref":{"kind":"device","deviceId":3},"action":"turnOn"}"#)?.ownValue, "a command written before the field")
  }

  func testTheRunSendsTheChoiceTheTileWasDrawnWith() throws {
    let tile = try self.tile(3)
    let plain = try body(
      WatchTilesWire.runRequest(hub: hub, token: "t", tile: tile, action: "turnOn", value: nil, unlocked: false, locale: "en"))
    XCTAssertNil(plain["choice"])
    let chosen = try body(
      WatchTilesWire.runRequest(
        hub: hub, token: "t", tile: tile, action: "turnOn", value: nil, unlocked: false, locale: "en", ownValue: humidity))
    XCTAssertEqual(chosen["choice"] as? [String: String], ["primaryValue": humidity])
    XCTAssertNil(chosen["unlocked"], "a choice never states the phone unlocked")
    let control = try body(
      WatchTilesWire.runControlRequest(
        hub: hub, token: "t", deviceId: 3, controlId: "cover.open", value: nil, unlocked: false, locale: "en", ownValue: humidity))
    XCTAssertEqual(control["choice"] as? [String: String], ["primaryValue": humidity])
  }

  // MARK: The read

  private func tile(_ id: Int, value: String = "21") throws -> WatchTile {
    let json = """
      {"v":1,"ref":{"kind":"device","deviceId":\(id)},"authority":\(id),"kind":"light","name":"Lamp","tone":"muted",
       "stateText":{"key":"s","params":{},"text":"On"},"value":{"key":"v","params":{},"text":"\(value)"},"guarded":false,
       "primaryGated":false,"secondary":[],"primary":{"id":"turnOn","label":{"key":"l","params":{},"text":"Turn on"},
       "confirm":null,"needsInput":false,"local":false}}
      """
    return try XCTUnwrap(WatchTilesWire.decodeTile(try JSONSerialization.jsonObject(with: Data(json.utf8))))
  }

  /// A hub that answers each device's tile with the value key it was asked under as the tile's value.
  private final class Tiles: WidgetTilesSource, @unchecked Sendable {
    private let lock = NSLock()
    private(set) var asked: [(ids: [Int], choices: [Int: String])] = []
    let make: (Int, String) -> WatchTile?
    init(make: @escaping (Int, String) -> WatchTile?) { self.make = make }
    func tiles(deviceIds: [Int]) async -> [WatchTile] { await tiles(deviceIds: deviceIds, choices: [:]) }
    func tiles(deviceIds: [Int], choices: [Int: String]) async -> [WatchTile] {
      lock.lock()
      asked.append((deviceIds, choices))
      lock.unlock()
      return deviceIds.compactMap { make($0, choices[$0] ?? "automatic") }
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

  func testEachCellIsReadUnderItsOwnValueAndItsCommandsCarryIt() async throws {
    let tiles = Tiles { id, key in try? self.tile(id, value: key) }
    let cells = DeviceValueCells.cells(picks: ["hub-a:1", "hub-a:2"], values: [entry(1, temperature), entry(1, humidity)]).cells
    let devices = await LevelDevicesRead.read(
      cells: cells, signedInSlot: "hub-a", tiles: tiles, values: NoValues(),
      designs: { ids, _, values in
        Dictionary(uniqueKeysWithValues: ids.compactMap { id in (try? self.design(id, ownValue: values[id])).map { (id, $0) } })
      }, log: nil)
    XCTAssertEqual(devices.map(\.tile.value), [temperature, humidity, "automatic"])
    XCTAssertEqual(devices.map(\.ownValue), [temperature, humidity, nil])
    XCTAssertEqual(tiles.asked.count, 2, "one read per round: device 1 is never twice in a call")
    XCTAssertEqual(tiles.asked.first?.choices, [1: temperature])
    let primary = devices.map { LevelData.tileRecord($0)["primary"] }
    XCTAssertEqual(primary.map { if case .command(let command)? = $0 { return command.ownValue } else { return "?" } }, [temperature, humidity, nil])
    let second = devices[1]
    let withCommand = LevelDevice(
      design: second.design, tile: second.tile, commands: ["light.on": WidgetCommand(ref: .device(1), action: "turnOn")], slot: second.slot,
      ownValue: second.ownValue)
    let commands = LevelData.data(withCommand).records["commands"] ?? [:]
    XCTAssertFalse(commands.isEmpty)
    for case .command(let command) in commands.values { XCTAssertEqual(command.ownValue, humidity) }
  }

  /// A pick kept from another server has the same device id as one of this server's: it draws nothing, and its value is never
  /// the one this server's device is read under.
  func testACellOfAnotherServerIsNeverDrawnWithThisServersDevice() async throws {
    let tiles = Tiles { id, key in try? self.tile(id, value: key) }
    let cells = [
      DeviceCellAsk(pick: "hub-b:1", valueKey: humidity), DeviceCellAsk(pick: "hub-a:1", valueKey: nil),
      DeviceCellAsk(pick: "hub-b:1", valueKey: temperature),
    ]
    let devices = await LevelDevicesRead.read(
      cells: cells, signedInSlot: "hub-a", tiles: tiles, values: NoValues(),
      designs: { ids, _, values in
        Dictionary(uniqueKeysWithValues: ids.compactMap { id in (try? self.design(id, ownValue: values[id])).map { (id, $0) } })
      }, log: nil)
    XCTAssertEqual(devices.map(\.tile.value), ["automatic"])
    XCTAssertEqual(devices.map(\.ownValue), [nil])
    XCTAssertEqual(tiles.asked.map(\.ids), [[1]], "the other server's cells ask nothing")
    XCTAssertEqual(tiles.asked.first?.choices, [:])
  }

  func testADesignReadForAnotherValueIsNotDrawn() async throws {
    let tiles = Tiles { id, key in try? self.tile(id, value: key) }
    let devices = await LevelDevicesRead.read(
      cells: [DeviceCellAsk(pick: "hub-a:1", valueKey: humidity)], signedInSlot: "hub-a", tiles: tiles, values: NoValues(),
      designs: { _, _, _ in [1: try! self.design(1, ownValue: nil)] }, log: nil)
    XCTAssertTrue(devices.isEmpty, "the automatic design beside the humidity tile would bind another reading")
  }

  func testTheDesignCacheKeepsWhatValueADesignWasReadFor() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent("values-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let cache = LevelDesignCache(directory: directory)
    cache.save(slot: "hub-a", designs: [1: try design(1, ownValue: humidity), 2: try design(2, ownValue: nil)])
    let held = cache.load(slot: "hub-a")
    XCTAssertEqual(held[1]?.ownValue, humidity)
    XCTAssertNil(held[2]?.ownValue)
  }

  func testTheTapTimeReadAndTheRunUseTheValueOfTheCommand() async throws {
    final class Hub: HTTPSending, @unchecked Sendable {
      var requests: [URLRequest] = []
      let tile: Data
      init(tile: Data) { self.tile = tile }
      func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
      func exchange(_ request: URLRequest) async throws -> HTTPResponse {
        requests.append(request)
        if request.httpMethod == "GET" { return HTTPResponse(status: 200, body: tile) }
        return HTTPResponse(status: 200, body: Data(#"{"result":{"data":{"json":{"ok":true}}}}"#.utf8))
      }
    }
    let tileJSON = """
      {"result":{"data":{"json":{"revision":"r","tiles":[{"v":1,"ref":{"kind":"device","deviceId":3},"authority":3,"kind":"light",
       "name":"Lamp","tone":"muted","stateText":{"key":"s","params":{},"text":"Off"},"value":null,"guarded":false,"primaryGated":false,
       "secondary":[],"primary":{"id":"turnOn","label":{"key":"l","params":{},"text":"Turn on"},"confirm":null,"needsInput":false,
       "local":false}}]}}}}
      """
    let hub = Hub(tile: Data(tileJSON.utf8))
    let credentials = ApiCredentials(endpoint: self.hub, token: "t", expiresAt: Date().addingTimeInterval(3600))
    let command = WidgetCommand(ref: .device(3), action: "turnOn", slot: "hub-a").valuing(humidity)
    _ = await WidgetTileCommand.run(command: command, unlocked: false, credentials: credentials, http: hub, signedInSlot: "hub-a")
    let read = try input(hub.requests.first)
    XCTAssertEqual((read["choices"] as? [[String: Any]])?.first?["deviceId"] as? Int, 3)
    if hub.requests.count > 1 { XCTAssertEqual(try body(hub.requests[1])["choice"] as? [String: String], ["primaryValue": humidity]) }
    XCTAssertEqual(hub.requests.count, 2, "the tile is read, then the command runs")
  }
}
