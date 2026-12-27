import Foundation
import XCTest

@testable import PushKitCore

private struct WrongAnswer: Error {}

/// The hub's four answers, read leniently: an unknown code or a missing field never fails one, and never becomes a 0.
final class SystemAnswersTests: XCTestCase {
  private func attention(_ raw: [String: Any]) throws -> SystemAttention {
    guard case .attention(let answer) = try SystemFixture.answer(.attention, raw) else { throw WrongAnswer() }
    return answer
  }
  private func summary(_ raw: [String: Any]) throws -> SystemSummary {
    guard case .summary(let answer) = try SystemFixture.answer(.summary, raw) else { throw WrongAnswer() }
    return answer
  }
  private func cluster(_ raw: [String: Any]) throws -> SystemCluster {
    guard case .cluster(let answer) = try SystemFixture.answer(.cluster, raw) else { throw WrongAnswer() }
    return answer
  }
  private func recordings(_ raw: [String: Any]) throws -> SystemRecordings {
    guard case .recordings(let answer) = try SystemFixture.answer(.recordings, raw) else { throw WrongAnswer() }
    return answer
  }

  func testAttentionAsTheHubDocumentsIt() throws {
    let answer = try attention(SystemFixture.raw("attention"))
    XCTAssertEqual(answer.checkedAt, SystemFixture.checked)
    XCTAssertEqual(answer.freshUntil, SystemFixture.checked.addingTimeInterval(900))
    let batteries = try XCTUnwrap(answer.family(.batteries).value)
    XCTAssertEqual(batteries.total, 2)
    XCTAssertEqual(batteries.unread, 1)
    XCTAssertEqual(batteries.threshold, 20)
    XCTAssertEqual(batteries.rows.map(\.deviceId), [101, 102])
    XCTAssertEqual(batteries.rows[0].level?.value, 4)
    XCTAssertNil(batteries.rows[0].since)
    let bin = try XCTUnwrap(answer.family(.consumables).value?.rows[1])
    XCTAssertEqual(bin.item?.name, "Dust bin")
    XCTAssertNil(bin.level)
    XCTAssertEqual(bin.word, .full)
    XCTAssertNil(bin.place)
    XCTAssertEqual(answer.family(.offline).value?.rows.first?.since, Date(timeIntervalSince1970: 1_766_610_000))
  }

  func testAFamilyNotReadOrNotThereIsUnread() throws {
    let raw = try SystemFixture.raw("attention")
    XCTAssertEqual(try attention(SystemFixture.with(raw, "families", "batteries", value: ["state": "unread"])).family(.batteries), .unread)
    XCTAssertEqual(try attention(SystemFixture.with(raw, "families", "batteries", value: NSNull())).family(.batteries), .unread)
    XCTAssertEqual(try attention(SystemFixture.with(raw, "families", "batteries", value: nil)).family(.batteries), .unread)
    // A state a newer hub invents, and a read without its total: neither is a zero.
    XCTAssertEqual(try attention(SystemFixture.with(raw, "families", "batteries", "state", value: "partial")).family(.batteries), .unread)
    XCTAssertEqual(try attention(SystemFixture.with(raw, "families", "batteries", "total", value: nil)).family(.batteries), .unread)
  }

  func testAnUnknownWordKeepsTheRowAndABrokenRowLosesOnlyItself() throws {
    let rows: [[String: Any]] = [
      ["deviceId": 1, "name": "A", "word": "sulking"], ["deviceId": 2, "word": "low"], ["name": "C", "word": "low", "level": ["value": 7, "unit": "%"]],
    ]
    let answer = try attention(SystemFixture.with(SystemFixture.raw("attention"), "families", "batteries", "rows", value: rows))
    let read = try XCTUnwrap(answer.family(.batteries).value?.rows)
    XCTAssertEqual(read.map(\.name), ["A", "C"])
    XCTAssertEqual(read[0].word, .unknown("sulking"))
    XCTAssertNil(read[1].deviceId)
  }

  func testAnAnswerWithNoTimeIsNoAnswerAndOneWithNoFreshnessLastsAQuarter() throws {
    let raw = try SystemFixture.raw("attention")
    XCTAssertNil(SystemWire.answer(.attention, raw: SystemFixture.with(raw, "checkedAt", value: nil)))
    XCTAssertEqual(
      try attention(SystemFixture.with(raw, "freshUntil", value: nil)).freshUntil, SystemFixture.checked.addingTimeInterval(900))
  }

  func testSummaryAsTheHubDocumentsIt() throws {
    let answer = try summary(SystemFixture.raw("summary"))
    XCTAssertEqual(answer.part(.batteries).count, 7)
    XCTAssertEqual(answer.part(.batteries).unread, 1)
    XCTAssertEqual(answer.part(.nodesDown).state, .unknown)
    XCTAssertNil(answer.part(.nodesDown).count)
    XCTAssertNil(answer.part(.nodesDown).unread)
    XCTAssertEqual(answer.part(.updates).worst.map(\.version), ["0.1.230", "0.4.12"])
    XCTAssertEqual(answer.part(.updates).worst.last?.word, .failed)
    XCTAssertEqual(answer.part(.storage).usedPercent, 90)
    XCTAssertEqual(answer.part(.storage).freeBytes, 193_273_528_320)
  }

  func testASummaryPartWithAnUnknownStateOrMissingIsUnknown() throws {
    let raw = try SystemFixture.raw("summary")
    XCTAssertEqual(try summary(SystemFixture.with(raw, "offline", "state", value: "panic")).part(.offline).state, .unknown)
    let missing = try summary(SystemFixture.with(raw, "offline", value: nil)).part(.offline)
    XCTAssertEqual(missing.state, .unknown)
    XCTAssertNil(missing.count)
  }

  func testClusterAsTheHubDocumentsItAndUnread() throws {
    let raw = try SystemFixture.raw("cluster")
    let answer = try cluster(raw)
    let nodes = try XCTUnwrap(answer.nodes.value)
    XCTAssertEqual([nodes.total, nodes.online], [2, 1])
    XCTAssertTrue(nodes.complete)
    XCTAssertEqual(nodes.rows[0].downSince, Date(timeIntervalSince1970: 1_766_866_800))
    XCTAssertNil(nodes.rows[0].cpuPercent)
    XCTAssertEqual(nodes.rows[1].memoryState, .attention)
    XCTAssertEqual(answer.analysis.framesPerSecond, 14)
    XCTAssertEqual(answer.hottest?.nodeName, "Hub")
    let blind = try cluster(SystemFixture.with(SystemFixture.with(raw, "nodes", value: ["state": "unread"]), "hottest", value: NSNull()))
    XCTAssertEqual(blind.nodes, .unread)
    XCTAssertNil(blind.hottest)
    // A list that does not say whether it is complete is not.
    XCTAssertEqual(try cluster(SystemFixture.with(raw, "nodes", "complete", value: nil)).nodes.value?.complete, false)
    XCTAssertNil(try cluster(SystemFixture.with(raw, "analysis", value: nil)).analysis.framesPerSecond)
  }

  func testRecordingsAsTheHubDocumentsThem() throws {
    let raw = try SystemFixture.raw("recordings")
    let answer = try recordings(raw)
    XCTAssertEqual(answer.cameras.value?.rows.map(\.state), [.stopped, .recording, .waiting])
    XCTAssertNil(answer.cameras.value?.rows[2].daysKept)
    XCTAssertEqual(answer.storage.value?.state, .attention)
    XCTAssertEqual(answer.storage.value?.classes.first?.usedPercent, 90)
    XCTAssertEqual(answer.storage.value?.estimatedDays, 14)
    let rows: [[String: Any]] = [["deviceId": 1, "name": "A", "state": "dreaming"]]
    XCTAssertEqual(try recordings(SystemFixture.with(raw, "cameras", "rows", value: rows)).cameras.value?.rows.first?.state, .unread)
    XCTAssertEqual(try recordings(SystemFixture.with(raw, "storage", value: ["state": "unread"])).storage, .unread)
  }

  // MARK: The document

  func testTheSystemSourceIsReadAndWrittenBackAndTodaysDesignsAreUntouched() throws {
    let json = #"{"designs":[{"version":2,"id":"s","name":"Batteries","place":"home","families":["small"],"sources":[{"key":"main","kind":"system","view":"batteries"}],"sizes":{},"tap":"open-app"},{"version":2,"id":"v","name":"Tank","families":["small"],"sources":[{"key":"main","kind":"device","deviceId":4}],"sizes":{"small":{"t":"value","bind":"main.text"}}}]}"#
    let list = try XCTUnwrap(WidgetDesignList.decode(Data(json.utf8)))
    XCTAssertEqual(list.designs[0].systemView, .batteries)
    XCTAssertFalse(list.designs[1].isSystem)
    XCTAssertNil(list.designs[1].sources[0].view)
    let again = try XCTUnwrap(list.encode().flatMap(WidgetDesignList.decode))
    XCTAssertEqual(again, list)
    XCTAssertTrue(WidgetDesignSlot.fits(list.designs[0], family: .small))
    XCTAssertFalse(WidgetDesignSlot.fits(list.designs[0], family: .large))
  }

  func testAViewOfANewerAppIsKeptAndHasNoView() throws {
    let source = try JSONDecoder().decode(WidgetSource.self, from: Data(#"{"key":"main","kind":"system","view":"solar"}"#.utf8))
    let design = WidgetDesign(id: "x", name: "x", families: [.small], sources: [source], sizes: [:])
    XCTAssertTrue(design.isSystem)
    XCTAssertNil(design.systemView)
    XCTAssertEqual(source.view, "solar")
  }

  func testOnlyTheSummariesOfTheSystemNeedAnAdministrator() {
    XCTAssertEqual(SystemView.allCases.filter(\.needsAdmin), [.summary, .cluster, .recordings, .storage])
  }
}
