import Foundation
import XCTest

@testable import PushKitCore

/// An alarm never disappears because a figure is missing, and nothing is "all well" while something was not read (planning#1667).
final class SystemTruthTests: XCTestCase {
  private let later = SystemFixture.checked.addingTimeInterval(3 * 3600)

  private func face(
    _ method: SystemQuery.Method, _ raw: [String: Any], _ view: SystemView, _ size: WidgetSizeClass, now: Date? = nil
  ) throws -> SystemFace {
    SystemFixture.faces(now ?? SystemFixture.checked.addingTimeInterval(60)).face(.answer(try SystemFixture.answer(method, raw)), view: view, size: size)
  }

  private func corner(_ method: SystemQuery.Method, _ raw: [String: Any], _ view: SystemView) throws -> WidgetCorner {
    SystemFixture.faces().corner(.answer(try SystemFixture.answer(method, raw)), view: view)
  }

  private func rectangle(_ face: SystemFace) -> [String] {
    if case .rectangle(_, let lines) = face.body { return lines }
    return ["no rectangle"]
  }

  private func circle(_ face: SystemFace) -> SystemRun? {
    if case .circle(_, let value) = face.body { return value }
    return nil
  }

  // MARK: Storage

  private func worst(_ name: String, _ percent: Int?) -> [String: Any] {
    ["name": name, "level": percent.map { ["value": $0, "unit": "%"] as [String: Any] } ?? NSNull(), "word": "low"]
  }

  private func storage(state: String = "attention", _ worst: [[String: Any]], percent: Any, unread: Int = 0) throws -> [String: Any] {
    let part: [String: Any] = [
      "state": state, "count": worst.count, "unread": unread, "worst": worst, "class": percent is NSNull ? NSNull() : "a", "usedPercent": percent,
      "freeBytes": percent is NSNull ? NSNull() : 193_273_528_320,
    ]
    return try SystemFixture.with(SystemFixture.raw("summary"), "storage", value: part)
  }

  private func storageTile(_ raw: [String: Any]) throws -> SystemTile {
    guard case .details(let tiles) = try face(.summary, raw, .summary, .large).body else { throw XCTSkip("no details") }
    return try XCTUnwrap(tiles.last)
  }

  func testAStorageAlarmWithNoFigureKeepsItsInkAndNamesTheStorage() throws {
    let raw = try storage([worst("Recordings", nil)], percent: NSNull())
    let alarm = SystemRun("–", .role(.warning), strong: true)
    let tile = try storageTile(raw)
    XCTAssertEqual(tile.value, alarm)
    XCTAssertEqual(tile.detail, "Recordings al limite")
    XCTAssertEqual(circle(try face(.summary, raw, .storage, .accessoryCircular)), alarm)
    XCTAssertEqual(rectangle(try face(.summary, raw, .storage, .accessoryRectangular)), ["Recordings al limite"])
    XCTAssertEqual(try corner(.summary, raw, .storage).label, "Spazio · Recordings al limite")
    let fine: [String: Any] = ["state": "fine", "count": 0, "unread": 0, "worst": []]
    let only = ["batteries", "consumables", "offline", "nodesDown", "updates"].reduce(raw) { SystemFixture.with($0, $1, value: fine) }
    XCTAssertEqual(rectangle(try face(.summary, only, .summary, .accessoryRectangular)), ["Spazio: Recordings al limite"])
  }

  func testTheSpaceLeftIsNeverPutUnderAnotherStoragesName() throws {
    let raw = try storage([worst("Recordings", nil)], percent: 42)
    let tile = try storageTile(raw)
    XCTAssertEqual(tile.detail, "Recordings al limite")
    XCTAssertEqual(tile.value, SystemRun("42%", .role(.warning), strong: true))
    XCTAssertEqual(rectangle(try face(.summary, raw, .storage, .accessoryRectangular)), ["Recordings al limite"])
    // The second of the list is the one the figures belong to.
    XCTAssertEqual(try storageTile(storage([worst("Events", nil), worst("Recordings", 90)], percent: 90)).detail, "Recordings: ne restano 180 GB")
    XCTAssertEqual(try storageTile(storage(state: "fine", [], percent: 42)).detail, "Restano 180 GB")
  }

  func testAPartlyReadStorageIsNotGreenInTheCircleAndTheCorner() throws {
    let raw = try storage(state: "fine", [], percent: 62, unread: 2)
    XCTAssertEqual(circle(try face(.summary, raw, .storage, .accessoryCircular)), SystemRun("62%", .muted, strong: true))
    XCTAssertEqual(circle(try face(.summary, raw, .storage, .accessoryCorner)), SystemRun("62%", .muted, strong: true))
    XCTAssertEqual(try corner(.summary, raw, .storage).label, "Spazio · 2 non letti")
    XCTAssertEqual(rectangle(try face(.summary, raw, .storage, .accessoryRectangular)), ["Restano 180 GB", "2 non letti"])
    XCTAssertEqual(try face(.summary, raw, .storage, .accessoryCircular).spokenValue, "62%, 2 non letti")
    let whole = try storage(state: "fine", [], percent: 62)
    XCTAssertEqual(circle(try face(.summary, whole, .storage, .accessoryCircular)), SystemRun("62%", .role(.success), strong: true))
    XCTAssertEqual(try corner(.summary, whole, .storage).label, "Spazio")
  }

  // MARK: Cluster

  private func node(_ name: String, cpu: Int = 20, memory: Int = 30, online: Bool = true) -> [String: Any] {
    [
      "name": name, "online": online, "downSince": online ? NSNull() : (SystemFixture.checked.timeIntervalSince1970 - 2400) * 1000,
      "cpuPercent": cpu, "cpuState": cpu >= 90 ? "attention" : "fine", "memoryPercent": memory, "memoryState": memory >= 85 ? "attention" : "fine",
    ]
  }

  private func cluster(_ rows: [[String: Any]], online: Int, total: Int, complete: Bool = true) throws -> [String] {
    let nodes: [String: Any] = ["state": "read", "total": total, "online": online, "complete": complete, "rows": rows]
    return rectangle(try face(.cluster, SystemFixture.with(SystemFixture.raw("cluster"), "nodes", value: nodes), .cluster, .accessoryRectangular))
  }

  func testTheClusterRectangleIsAllWellOnlyWhenNothingIsWrong() throws {
    XCTAssertEqual(try cluster([node("Hub"), node("Study node")], online: 2, total: 2), ["Tutto a posto"])
    XCTAssertEqual(try cluster([node("Hub", memory: 88), node("Study node")], online: 2, total: 2), ["Hub RAM 88%"])
    XCTAssertEqual(try cluster([node("Hub", cpu: 95, memory: 88)], online: 1, total: 1), ["Hub CPU 95% RAM 88%"])
    XCTAssertEqual(try cluster([node("Hub")], online: 1, total: 2), ["1 nodo spento"])
    XCTAssertEqual(try cluster([node("Hub")], online: 1, total: 1, complete: false), ["di alcuni nodi non si sa"])
    // A row that could not be read: its load is not known.
    XCTAssertEqual(try cluster([node("Hub")], online: 2, total: 2), ["di alcuni nodi non si sa"])
  }

  func testTheClusterRectangleKeepsANodeOffBesideWhatElseIsWrong() throws {
    let down = node("Garage node", online: false)
    XCTAssertEqual(try cluster([down, node("Hub")], online: 1, total: 2), ["Garage node spento", "da 40 min"])
    // As approved: a node that is off has both lines, before one that works too hard.
    XCTAssertEqual(try cluster([down, node("Hub", memory: 88)], online: 1, total: 2), ["Garage node spento", "da 40 min"])
    XCTAssertEqual(try cluster([down, node("Hub")], online: 1, total: 3), ["Garage node", "2 nodi spenti"])
    XCTAssertEqual(try cluster([down, node("Hub")], online: 1, total: 2, complete: false), ["Garage node spento da 40 min", "di alcuni nodi non si sa"])
  }

  // MARK: Recordings

  func testRecordingsSayThatTheSpaceWasNotRead() throws {
    let raw = try SystemFixture.with(SystemFixture.cameras(10), "storage", value: ["state": "unread"])
    for size in [WidgetSizeClass.small, .medium, .large] {
      XCTAssertEqual(try face(.recordings, raw, .recordings, size).footer?.note, "spazio non letto", "\(size)")
    }
    XCTAssertTrue(rectangle(try face(.recordings, raw, .recordings, .accessoryRectangular)).contains("spazio non letto"))
  }

  func testAStorageReadInPartSaysSoAndIsNotGreen() throws {
    let one: [String: Any] = ["class": "a", "name": "Events", "state": "fine", "usedPercent": 42, "usedBytes": 1_785_847_401_676, "totalBytes": 1_979_120_929_996, "unread": 1]
    let blind: [String: Any] = ["class": "b", "name": "Clips", "state": "unknown", "usedPercent": NSNull(), "unread": 2]
    let raw = try SystemFixture.with(
      SystemFixture.cameras(10), "storage",
      value: ["state": "read", "classes": [one, blind], "class": "a", "usedPercent": 42, "freeBytes": 193_273_528_320, "estimatedDays": 14] as [String: Any])
    guard case .cameras(_, _, let storages) = try face(.recordings, raw, .recordings, .large).body else { return XCTFail("no storages") }
    XCTAssertEqual(storages.map(\.value), ["1,6 di 1,8 TB · 1 non letto", "2 non letti"])
    XCTAssertEqual(storages.map(\.bar.ink), [.muted, .muted])
    let medium = try face(.recordings, raw, .recordings, .medium)
    XCTAssertEqual(medium.footer?.note, "restano 180 GB · 3 non letti")
    guard case .cameras(_, let bar?, _) = medium.body else { return XCTFail("no bar") }
    XCTAssertEqual(bar, SystemBar(fraction: 0.42, ink: .muted))
    XCTAssertEqual(try face(.recordings, raw, .recordings, .small).footer?.note, "Restano 180 GB · 3 non letti")
  }

  // MARK: Old answers

  func testAnOldRectangleKeepsWhatWasNotRead() throws {
    let raw = try SystemFixture.raw("attention")
    let lines = rectangle(try face(.attention, raw, .offline, .accessoryRectangular, now: later))
    XCTAssertEqual(lines.count, 2)
    XCTAssertEqual(lines.first, "Garden plug 3 g")
    XCTAssertTrue(lines.last?.contains("21:00") == true && lines.last?.contains("2 non letti") == true, "\(lines)")
    let quiet = rectangle(try face(.attention, SystemFixture.with(raw, "families", "offline", "unread", value: 0), .offline, .accessoryRectangular, now: later))
    XCTAssertTrue(quiet.last?.hasPrefix("dati de") == true, "\(quiet)")
  }
}
