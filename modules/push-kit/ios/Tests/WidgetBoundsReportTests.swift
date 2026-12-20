import Foundation
import Testing

@testable import PushKitCore

// A tree cut to the bounds says what it cut (planning#1399, devices widgets): a silent drop reads as "never happened".

private func nested(depth: Int) -> WidgetNode {
  var node = WidgetNode.text(text: "leaf", bind: nil, style: WidgetTextStyle())
  for _ in 1..<depth { node = .stack(axis: .column, space: .none, align: .start, box: WidgetBox(), children: [node]) }
  return node
}

private func wide(children: Int) -> WidgetNode {
  .stack(
    axis: .column, space: .none, align: .start, box: WidgetBox(),
    children: (0..<children).map { _ in .text(text: "x", bind: nil, style: WidgetTextStyle()) })
}

private func logLines(_ store: PushKitLogStore) -> [PushKitLogEntry] { store.readLogs(source: "test") }

private func fixtureStore() -> PushKitLogStore {
  let dir = FileManager.default.temporaryDirectory.appendingPathComponent("bounds-\(UUID().uuidString)", isDirectory: true)
  return PushKitLogStore(directory: dir, maxEntries: 50, flushInterval: 60)
}

@Suite("Widget bounds report")
struct WidgetBoundsReportTests {
  @Test("a ten-deep tree reports the nodes cut for depth")
  func deepTreeReportsDepth() {
    var report = WidgetBoundsReport()
    let kept = nested(depth: 10).bounded(report: &report)
    #expect(report.droppedForDepth == 2)
    #expect(report.droppedForBudget == 0)
    #expect(kept.count == WidgetBounds.maxDepth)
  }

  @Test("an eighty-node tree reports the nodes cut for the budget")
  func wideTreeReportsBudget() {
    var report = WidgetBoundsReport()
    let kept = wide(children: 79).bounded(report: &report)
    #expect(kept.count == WidgetBounds.maxNodes)
    #expect(report.droppedForBudget == 80 - WidgetBounds.maxNodes)
    #expect(report.droppedForDepth == 0)
  }

  @Test("a tree inside the bounds reports nothing, and bounded() keeps its answer")
  func smallTreeReportsNothing() {
    var report = WidgetBoundsReport()
    let tree = wide(children: 5)
    #expect(tree.bounded(report: &report) == tree.bounded())
    #expect(report.isEmpty)
  }

  @Test("a design built over-deep writes one warning for its size class, with counts and no names")
  func designLogsDrops() {
    let store = fixtureStore()
    let log = PushKitLog(subsystem: "test", source: "test", store: store)
    _ = WidgetDesign(
      id: "d1-\(UUID().uuidString)", name: "Kitchen", families: [.small, .medium], sources: [],
      sizes: [.small: nested(depth: 10), .medium: wide(children: 3)], log: log)
    store.flush()
    let lines = logLines(store)
    #expect(lines.count == 1)
    #expect(lines.first?.level == "warn")
    #expect(lines.first?.metadata?["size"] == "small")
    #expect(lines.first?.metadata?["droppedForDepth"] == "2")
    #expect(lines.first?.message.contains("Kitchen") == false)
  }

  @Test("a document decoded over-deep logs the nodes the decoder refused, once per size class")
  func decodeLogsRefusals() throws {
    var deep = #"{"kind":"text","text":"leaf"}"#
    for _ in 0..<12 { deep = #"{"kind":"column","children":["# + deep + "]}" }
    let json = #"{"version":2,"place":"home","id":"x-\#(UUID().uuidString)","name":"X","families":["small"],"sources":[],"sizes":{"small":\#(deep)}}"#
    let store = fixtureStore()
    let log = PushKitLog(subsystem: "test", source: "test", store: store)
    _ = try JSONDecoder.widget(log: log).decode(WidgetDesign.self, from: Data(json.utf8))
    store.flush()
    let lines = logLines(store)
    #expect(lines.count == 1)
    #expect(lines.first?.metadata?["size"] == "small")
    #expect(Int(lines.first?.metadata?["refused"] ?? "0") ?? 0 > 0)
  }
}
