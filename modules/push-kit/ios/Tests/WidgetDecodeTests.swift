import Foundation
import Testing

@testable import PushKitCore

// How a stored design list is read (planning#1399): one element this build cannot read never takes the others down, and
// the tree bounds are enforced while the tree is decoded, not after.

@Suite("Widget decoding")
struct WidgetDecodeTests {
  private let v1 = #"{"version":1,"id":"old","name":"Old","families":["small"],"template":"value","bindings":[]}"#
  private let v2 = #"{"version":2,"place":"home","id":"new","name":"New","families":["small"],"sources":[],"sizes":{"small":{"kind":"text","text":"ok"}}}"#

  @Test("a list with one v1 and one v2 element keeps both: the v1 one draws the notice, the v2 one renders")
  func oneBadElementKeepsTheList() throws {
    let json = #"{"slot":"hub-a","designs":[\#(v1),\#(v2)]}"#
    let list = try #require(WidgetDesignList.decode(Data(json.utf8)))
    #expect(list.slot == "hub-a")
    #expect(list.designs.map(\.id) == ["old", "new"])
    let old = list.designs[0]
    #expect(old.tree(for: .small) == nil)
    let notice = WidgetInterpreter(design: old, data: WidgetData(), languages: ["en"]).draw(.small)
    #expect(notice == .notice(WidgetText.unsupported(preferredLanguages: ["en"])))
    guard case .text(let literal, _, _)? = list.designs[1].tree(for: .small) else {
      Issue.record("the v2 element lost its tree")
      return
    }
    #expect(literal == "ok")
  }

  @Test("an element with no id at all is dropped, the rest of the list stays")
  func anElementWithoutIdIsDropped() throws {
    let json = #"{"designs":[{"junk":true},\#(v2)]}"#
    let list = try #require(WidgetDesignList.decode(Data(json.utf8)))
    #expect(list.designs.map(\.id) == ["new"])
  }

  @Test("a notice design survives being written and read again")
  func noticeDesignRoundTrips() throws {
    let list = try #require(WidgetDesignList.decode(Data(#"{"designs":[\#(v1)]}"#.utf8)))
    let bytes = try #require(list.encode())
    let back = try #require(WidgetDesignList.decode(bytes))
    #expect(back == list)
  }

  @Test("a tree a hundred levels deep is refused while it is decoded: the decoder never descends past the bound")
  func depthIsBoundedWhileDecoding() throws {
    var nested = #"{"kind":"text","text":"leaf"}"#
    for _ in 0..<100 { nested = #"{"kind":"column","children":["# + nested + "]}" }
    let json = #"{"version":2,"place":"home","id":"x","name":"X","families":["small"],"sources":[],"sizes":{"small":\#(nested)}}"#
    let state = WidgetDecodeGuard()
    let decoder = JSONDecoder()
    decoder.userInfo[.widgetGuard] = state
    let design = try decoder.decode(WidgetDesign.self, from: Data(json.utf8))
    #expect(state.visited <= WidgetBounds.maxDepth + 1)
    #expect(state.refused > 0)
    #expect(design.tree(for: .small)?.count ?? 0 <= WidgetBounds.maxNodes)
  }

  @Test("a tree of a hundred siblings stops taking nodes at the budget, and each size class has its own budget")
  func nodeBudgetIsPerTree() throws {
    let wide = (0..<100).map { _ in #"{"kind":"text","text":"n"}"# }.joined(separator: ",")
    let tree = #"{"kind":"column","children":[\#(wide)]}"#
    let json = #"{"version":2,"place":"home","id":"x","name":"X","families":["small","medium"],"sources":[],"sizes":{"small":\#(tree),"medium":\#(tree)}}"#
    let state = WidgetDecodeGuard()
    let decoder = JSONDecoder()
    decoder.userInfo[.widgetGuard] = state
    let design = try decoder.decode(WidgetDesign.self, from: Data(json.utf8))
    #expect(design.tree(for: .small)?.count == WidgetBounds.maxNodes)
    #expect(design.tree(for: .medium)?.count == WidgetBounds.maxNodes)
  }
}
