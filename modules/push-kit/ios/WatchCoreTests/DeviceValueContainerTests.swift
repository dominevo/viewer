import XCTest

@testable import PushKitCore
@testable import WatchCore

/// "Values shown" of a picked container (planning#1640): one section, Automatic and the primary child's values first, then each
/// other child as "Child · value". An entry of another child makes the cell that child, exactly as if it were picked directly.
final class DeviceValueContainerTests: XCTestCase {
  private let temperature = "measurement:temperature"
  private let state = "state"
  private let container = DevicePick(slot: "hub-a", deviceId: 10)

  private func options(_ id: Int, _ values: [(String, String, String?)], automatic: String? = nil) -> DeviceValueOptions {
    DeviceValueOptions(deviceId: id, values: values.map { .init(key: $0.0, label: $0.1, display: $0.2) }, automatic: automatic)
  }

  // MARK: The entry id

  func testAnEntryOfAnotherChildCarriesTheChildAndReadsBack() {
    let entry = DeviceValuePick(pick: container, valueKey: state, childId: 12)
    XCTAssertEqual(DeviceValuePick(id: entry.id), entry)
    XCTAssertEqual(entry.cell, DevicePick(slot: "hub-a", deviceId: 12))
    XCTAssertNotEqual(entry.id, DeviceValuePick(pick: container, valueKey: state).id)
  }

  func testAnEntryWrittenBeforeChildrenReadsAsItDid() {
    let old = "hub-a:10\u{1F}\(temperature)"
    XCTAssertEqual(DeviceValuePick(id: old), DeviceValuePick(pick: container, valueKey: temperature))
    XCTAssertEqual(DeviceValuePick(pick: container, valueKey: temperature).id, old)
    XCTAssertEqual(DeviceValuePick(id: old)?.cell, container)
    XCTAssertEqual(DeviceValuePick(pick: container, valueKey: nil).id, "hub-a:10\u{1F}")
  }

  func testAChildThatIsNoDeviceIsNoEntryAndTheContainerItselfIsNoChild() {
    XCTAssertNil(DeviceValuePick(id: "hub-a:10\u{1F}\(state)\u{1F}lamp"))
    XCTAssertNil(DeviceValuePick(id: "hub-a:10\u{1F}\(state)\u{1F}-3"))
    XCTAssertNil(DeviceValuePick(id: "hub-a:10\u{1F}\(state)\u{1F}12\u{1F}13"))
    XCTAssertNil(DeviceValuePick(pick: container, valueKey: state, childId: 10).childId)
  }

  // MARK: The section

  func testTheOtherChildrenAreTheOnesTheHubListsWithoutThePrimary() {
    let containers = [WatchContainer(id: 10, primaryChildId: 11, childIds: [11, 12, 13]), WatchContainer(id: 20, primaryChildId: nil, childIds: [21])]
    XCTAssertEqual(DeviceValueSection.otherChildren(of: 10, containers: containers), [12, 13])
    XCTAssertEqual(DeviceValueSection.otherChildren(of: 20, containers: containers), [21], "no primary: every child is another child")
    XCTAssertEqual(DeviceValueSection.otherChildren(of: 12, containers: containers), [], "a child picked directly has its own section")
  }

  func testASectionListsAutomaticThenThePrimaryValuesThenEachOtherChildValue() {
    let rows = DeviceValueSection.rows(
      pick: container, own: options(10, [(temperature, "Temperature", "21 °C")], automatic: "Temperature"),
      others: [
        .init(id: 12, name: "Swing", options: options(12, [(state, "State", "On"), ("power", "Power", nil)])),
        .init(id: 13, name: "Filter", options: nil),
      ])
    XCTAssertEqual(rows.map(\.title), [nil, "Temperature", "Swing · State", "Swing · Power"])
    XCTAssertEqual(rows.map(\.now), ["Temperature", "21 °C", "On", nil])
    XCTAssertEqual(rows.map(\.hubLabel), [nil, "Temperature", "State", "Power"], "a cell is named after the value, not after the child twice")
    XCTAssertEqual(
      rows.map(\.entry),
      [
        DeviceValuePick(pick: container, valueKey: nil), DeviceValuePick(pick: container, valueKey: temperature),
        DeviceValuePick(pick: container, valueKey: state, childId: 12), DeviceValuePick(pick: container, valueKey: "power", childId: 12),
      ])
  }

  func testADeviceThatIsNoContainerHasTheSectionItHad() {
    let rows = DeviceValueSection.rows(pick: container, own: options(10, [(temperature, "Temperature", nil)]), others: [])
    XCTAssertEqual(rows.map(\.title), [nil, "Temperature"])
    XCTAssertEqual(DeviceValueSection.rows(pick: container, own: nil, others: []).map(\.title), [nil])
  }

  // MARK: Cells

  func testAnEntryOfAnotherChildIsTheCellOfThatChildPickedDirectly() {
    let entries = [DeviceValuePick(pick: container, valueKey: nil).id, DeviceValuePick(pick: container, valueKey: state, childId: 12).id]
    let plan = DeviceValueCells.cells(picks: ["hub-a:10", "hub-a:2"], values: entries, labels: [entries[1]: "State"])
    XCTAssertEqual(
      plan.cells,
      [
        DeviceCellAsk(pick: "hub-a:10", valueKey: nil), DeviceCellAsk(pick: "hub-a:12", valueKey: state, label: "State"),
        DeviceCellAsk(pick: "hub-a:2", valueKey: nil),
      ])
    XCTAssertEqual(plan.orphaned, 0)
    let direct = DeviceValueCells.cells(
      picks: ["hub-a:12"], values: [DeviceValuePick(pick: DevicePick(slot: "hub-a", deviceId: 12), valueKey: state).id], labels: [:])
    XCTAssertEqual(plan.cells[1].pick, direct.cells[0].pick)
    XCTAssertEqual(plan.cells[1].valueKey, direct.cells[0].valueKey)
  }

  func testOnlyChildEntriesTickedDrawNoCellOfTheContainerItself() {
    let plan = DeviceValueCells.cells(
      picks: ["hub-a:10"],
      values: [
        DeviceValuePick(pick: container, valueKey: state, childId: 12).id, DeviceValuePick(pick: container, valueKey: state, childId: 13).id,
        DeviceValuePick(pick: container, valueKey: state, childId: 12).id,
      ])
    XCTAssertEqual(plan.cells, [DeviceCellAsk(pick: "hub-a:12", valueKey: state), DeviceCellAsk(pick: "hub-a:13", valueKey: state)])
  }

  func testAChildEntryOfAContainerNoLongerPickedIsCountedAndDrawsNothing() {
    let plan = DeviceValueCells.cells(picks: ["hub-a:2"], values: [DeviceValuePick(pick: container, valueKey: state, childId: 12).id])
    XCTAssertEqual(plan.cells, [DeviceCellAsk(pick: "hub-a:2", valueKey: nil)])
    XCTAssertEqual(plan.orphaned, 1)
  }

  // MARK: The command of such a cell

  /// A hub that answers a tile per device: `kinds` says what each device is and what its primary asks.
  private final class Tiles: WidgetTilesSource, @unchecked Sendable {
    private let lock = NSLock()
    private(set) var asked: [(ids: [Int], choices: [Int: String])] = []
    let make: (Int) -> WatchTile?
    init(make: @escaping (Int) -> WatchTile?) { self.make = make }
    func tiles(deviceIds: [Int]) async -> [WatchTile] { await tiles(deviceIds: deviceIds, choices: [:]) }
    func tiles(deviceIds: [Int], choices: [Int: String]) async -> [WatchTile] {
      lock.lock()
      asked.append((deviceIds, choices))
      lock.unlock()
      return deviceIds.compactMap(make)
    }
  }

  private struct NoValues: WidgetValueSource {
    func values(for sources: [WidgetSource]) async -> [WidgetValue] { sources.map { _ in WidgetValue(value: .number(0)) } }
  }

  private func tile(_ id: Int, kind: String, action: String, confirm: String?, guarded: Bool) throws -> WatchTile {
    let json = """
      {"v":1,"ref":{"kind":"device","deviceId":\(id)},"authority":\(id),"kind":"\(kind)","name":"Device \(id)","tone":"muted",
       "stateText":{"key":"s","params":{},"text":"Closed"},"value":{"key":"v","params":{},"text":"-"},"guarded":\(guarded),
       "primaryGated":false,"secondary":[],"primary":{"id":"\(action)","label":{"key":"l","params":{},"text":"Go"},
       "confirm":\(confirm.map { "\"\($0)\"" } ?? "null"),"needsInput":false,"local":false}}
      """
    return try XCTUnwrap(WatchTilesWire.decodeTile(try JSONSerialization.jsonObject(with: Data(json.utf8))))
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

  private func primary(_ cells: [DeviceCellAsk], hub tiles: Tiles) async throws -> [(command: WidgetCommand?, confirm: String?)] {
    let devices = await LevelDevicesRead.read(
      cells: cells, signedInSlot: "hub-a", tiles: tiles, values: NoValues(),
      designs: { ids, _, values in
        Dictionary(uniqueKeysWithValues: ids.compactMap { id in (try? self.design(id, ownValue: values[id])).map { (id, $0) } })
      }, log: nil)
    return devices.map { device in
      let record = LevelData.tileRecord(device)
      var command: WidgetCommand?
      if case .command(let found)? = record["primary"] { command = found }
      var confirm: String?
      if case .text(let word)? = record["primary.confirm"] { confirm = word }
      return (command, confirm)
    }
  }

  /// A lock, a door, a garage, an alarm and a plain switch, each the other child of a container: the command goes to the child and
  /// asks what it asks when the child is picked directly.
  func testACommandOfAChildCellGoesToTheChildAndKeepsEveryConfirmation() async throws {
    let children: [(id: Int, kind: String, action: String, confirm: String?, guarded: Bool)] = [
      (12, "lock", "unlock", "unlock", true), (13, "cover", "open", "garage-open", true), (14, "alarm", "disarm", "disarm", true),
      (15, "lock", "lock", nil, true), (16, "switch", "turnOn", nil, false), (17, "cover", "close", "garage-close", false),
    ]
    let make: (Int) -> WatchTile? = { id in
      children.first { $0.id == id }.flatMap { try? self.tile($0.id, kind: $0.kind, action: $0.action, confirm: $0.confirm, guarded: $0.guarded) }
    }
    let viaContainer = Tiles(make: make)
    let entries = children.map { DeviceValuePick(pick: container, valueKey: state, childId: $0.id).id }
    let fromContainer = try await primary(DeviceValueCells.cells(picks: ["hub-a:10"], values: entries).cells, hub: viaContainer)

    let directly = Tiles(make: make)
    let picks = children.map { "hub-a:\($0.id)" }
    let direct = try await primary(
      DeviceValueCells.cells(
        picks: picks, values: children.map { DeviceValuePick(pick: DevicePick(slot: "hub-a", deviceId: $0.id), valueKey: state).id }
      ).cells, hub: directly)

    XCTAssertEqual(fromContainer.count, children.count)
    XCTAssertEqual(fromContainer.map(\.command), direct.map(\.command))
    XCTAssertEqual(fromContainer.map(\.confirm), direct.map(\.confirm))
    XCTAssertEqual(viaContainer.asked.map(\.ids), [children.map(\.id)], "the container itself is never asked for a child's cell")
    XCTAssertEqual(viaContainer.asked.first?.choices, Dictionary(uniqueKeysWithValues: children.map { ($0.id, state) }))
    for (child, cell) in zip(children, fromContainer) {
      let command = try XCTUnwrap(cell.command)
      XCTAssertEqual(command.ref, .device(child.id))
      XCTAssertEqual(command.slot, "hub-a")
      XCTAssertEqual(command.ownValue, state)
      XCTAssertNil(command.choiceFrom, "the cell is the child's own tile, not the container's stand-in")
      if child.confirm != nil { XCTAssertNotNil(command.confirm, "what the hub says asks first still asks") }
      if command.confirm != nil {
        XCTAssertEqual(command.action, LevelData.openAction, "a command that asks opens the device, it never runs from the widget")
      } else {
        XCTAssertEqual(command.action, child.action)
        XCTAssertEqual(command.guarded, child.guarded, "a guarded device runs only from the authenticated intent")
      }
    }
  }
}
