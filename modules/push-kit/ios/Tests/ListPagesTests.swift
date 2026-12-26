import XCTest

@testable import PushKitCore

/// A list that turns pages inside a notification (planning#1550): the arithmetic, the words, and which lists are paged.
final class ListPagesTests: XCTestCase {
  // MARK: arithmetic

  func testPagesOfNineByFourAreFourFourAndOne() {
    let list = ListPages(total: 9, limit: 4)
    XCTAssertEqual(list.count, 3)
    XCTAssertEqual((0..<3).map { list.rows(on: $0) }, [0..<4, 4..<8, 8..<9])
    XCTAssertEqual((0..<3).map(list.canGoBack), [false, true, true])
    XCTAssertEqual((0..<3).map(list.canGoForward), [true, true, false])
  }

  func testAFullLastPageAddsNoEmptyOne() {
    XCTAssertEqual(ListPages(total: 8, limit: 4).count, 2)
    XCTAssertEqual(ListPages(total: 200, limit: 16).count, 13)
    XCTAssertEqual(ListPages(total: 0, limit: 4).count, 1)
    XCTAssertEqual(ListPages(total: 0, limit: 4).rows(on: 0), 0..<0)
  }

  func testAPageThatDoesNotExistIsTheNearestOne() {
    let list = ListPages(total: 9, limit: 4)
    XCTAssertEqual(list.rows(on: 7), 8..<9)
    XCTAssertEqual(list.rows(on: -2), 0..<4)
    XCTAssertFalse(list.canGoForward(from: 7))
    XCTAssertFalse(list.canGoBack(from: -2))
    XCTAssertEqual(ListPages(total: -3, limit: 0), ListPages(total: 0, limit: 1))
  }

  // MARK: the page of each list

  func testEachListKeepsItsOwnPageAndStopsAtItsEnds() {
    let list = ListPages(total: 9, limit: 4)
    var book = ListPageBook()
    XCTAssertEqual(book.page(of: "a", in: list), 0)
    for _ in 0..<5 { book.turn("a", by: 1, in: list) }
    XCTAssertEqual(book.page(of: "a", in: list), 2)
    XCTAssertEqual(book.page(of: "b", in: list), 0)
    book.turn("a", by: -1, in: list)
    XCTAssertEqual(book.page(of: "a", in: list), 1, "one tap back leaves the last page")
  }

  func testAReloadKeepsThePageAndFewerRowsClampIt() {
    var book = ListPageBook()
    book.turn("a", by: 2, in: ListPages(total: 9, limit: 4))
    XCTAssertEqual(book.page(of: "a", in: ListPages(total: 9, limit: 4)), 2)
    let fewer = ListPages(total: 6, limit: 4)
    XCTAssertEqual(book.page(of: "a", in: fewer), 1)
    book.turn("a", by: -1, in: fewer)
    XCTAssertEqual(book.page(of: "a", in: fewer), 0, "back goes from the page that is shown")
  }

  // MARK: words

  func testTheRangeIsWrittenAndSpokenInBothLanguages() {
    let list = ListPages(total: 9, limit: 4)
    let italian = ListPagerWords(languages: ["it-IT"]), english = ListPagerWords(languages: ["en-US"])
    XCTAssertEqual(italian.range(0, in: list), "1–4 di 9")
    XCTAssertEqual(english.range(1, in: list), "5–8 of 9")
    XCTAssertEqual(italian.range(2, in: list), "9 di 9", "a page of one row is not a range")
    XCTAssertEqual(italian.spokenRange(0, in: list), "da 1 a 4 di 9")
    XCTAssertEqual(english.spokenRange(0, in: list), "1 to 4 of 9")
    XCTAssertEqual([italian.previous, italian.next], ["Pagina precedente", "Pagina successiva"])
    XCTAssertEqual([english.previous, english.next], ["Previous page", "Next page"])
  }

  // MARK: which lists are paged

  private let row: [String: Any] = ["kind": "text", "bind": "$.n"]

  private func list(_ extra: [String: Any] = [:]) -> [String: Any] {
    ["kind": "list", "of": "r.rows", "limit": 4, "paged": true, "item": row, "overflow": ["kind": "text", "bind": "$.moreText"]]
      .merging(extra) { $1 }
  }

  private func rows(_ count: Int) -> [[String: Any]] {
    (0..<count).map { ["n": ["t": "text", "v": "r\($0)"], "on": ["t": "flag", "v": $0 % 2 == 0]] }
  }

  private func draw(_ tree: [String: Any], rows count: Int = 9, records: [String: Any] = [:]) throws -> WidgetDraw {
    let body: [String: Any] = ["v": 1, "tree": tree, "data": ["records": records, "collections": ["r.rows": rows(count)]]]
    return try NotificationContentWire.decode(JSONSerialization.data(withJSONObject: body)).get().draw(languages: ["en"])
  }

  private func paged(_ draw: WidgetDraw) -> [DrawPages] {
    switch draw {
    case .pages(let list): return [list]
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.flatMap(paged)
    default: return []
    }
  }

  private func texts(_ draw: WidgetDraw) -> [String] {
    switch draw {
    case .text(let text, _, _, _, _, _, _): return [text]
    case .slot(_, let inner): return texts(inner)
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.flatMap(texts)
    case .pages(let list): return list.rows.flatMap(texts)
    default: return []
    }
  }

  func testMoreRowsThanAPageArePagedWithEveryRowAndNoOverflowMark() throws {
    let list = try XCTUnwrap(paged(draw(list(["divided": true]))).first)
    XCTAssertEqual(list.pages, ListPages(total: 9, limit: 4))
    XCTAssertEqual(list.rows.flatMap(texts), (0..<9).map { "r\($0)" })
    XCTAssertTrue(list.divided)
  }

  func testAPageOrLessAndAListThatDoesNotAskAreDrawnAsBefore() throws {
    for count in [0, 1, 4] {
      XCTAssertEqual(try draw(list(), rows: count), try draw(list(["paged": false]), rows: count), "\(count) rows")
    }
    for unasked: Any in [false, "yes", 1, NSNull()] {
      XCTAssertEqual(texts(try draw(list(["paged": unasked]))), ["r0", "r1", "r2", "+6"], "\(unasked)")
    }
  }

  func testAListTheContractDoesNotPageIsDrawnUnpaged() throws {
    XCTAssertEqual(texts(try draw(list(["axis": "row"]))), ["r0", "r1", "r2", "+6"])
    XCTAssertEqual(texts(try draw(list(["cols": 2]))), ["r0", "r1", "r2", "+6"])
    let nested = try draw(["kind": "list", "of": "r.rows", "limit": 1, "paged": true, "item": list()], rows: 9)
    XCTAssertEqual(paged(nested).count, 1, "the outer one")
    XCTAssertEqual(texts(nested).prefix(4), ["r0", "r1", "r2", "+6"], "the inner one is not")
    XCTAssertEqual(texts(try draw(list(), rows: 201)), ["r0", "r1", "r2", "+198"], "past the bound")
    XCTAssertEqual(paged(try draw(list(), rows: 200)).first?.rows.count, 200)
  }

  func testHiddenRowsAreNotCounted() throws {
    let some = ["kind": "column", "showIf": "$.on", "children": [row]] as [String: Any]
    XCTAssertEqual(paged(try draw(list(["item": some]))).first?.rows.count, 5)
    let fits = try draw(list(["item": some]), rows: 7)
    XCTAssertEqual(texts(fits), ["r0", "r2", "r4", "r6"], "four can be seen: no pager, and nothing left out")
    XCTAssertTrue(paged(fits).isEmpty)
  }

  func testOnlyAnAreaWithAPagerGetsTheTallerCap() throws {
    let tree: [String: Any] = ["kind": "column", "children": [["kind": "row", "children": [list()]]]]
    let (nine, four) = (try draw(tree), try draw(tree, rows: 4))
    let paged = NotificationContentLimits.area(of: nine, userScale: 1) { _, _ in 440 }
    XCTAssertEqual(paged, .init(draw: nine, fit: .init(scale: 1, points: 440, clipped: false)))
    let plain = NotificationContentLimits.area(of: four, userScale: 1) { _, _ in 440 }
    XCTAssertEqual(plain, .init(draw: four, fit: .init(scale: 1, points: 360, clipped: true)))
  }

  /// A pager cut off at the foot would leave rows nobody can reach: first the text shrinks, then the pagers go, all of them.
  func testAnAreaWhosePagerWouldBeCutIsDrawnUnpaged() throws {
    let tree: [String: Any] = ["kind": "column", "children": [["kind": "row", "children": [list(["divided": true])]], list()]]
    let nine = try draw(tree)
    let shrunk = NotificationContentLimits.area(of: nine, userScale: 2) { _, scale in scale > 1 ? 600 : 550 }
    XCTAssertEqual(shrunk, .init(draw: nine, fit: .init(scale: 1, points: 550, clipped: false)), "it fits at the lowest scale")
    let cut = NotificationContentLimits.area(of: nine, userScale: 2) { tree, _ in tree.hasPager ? 561 : 170 }
    XCTAssertTrue(paged(cut.draw).isEmpty)
    XCTAssertEqual(texts(cut.draw), ["r0", "r1", "r2", "+6", "r0", "r1", "r2", "+6"])
    XCTAssertEqual(cut.fit, .init(scale: 2, points: 340, clipped: false), "measured again, for the tree that is drawn")
    let never: [String: Any] = [
      "kind": "column", "children": [["kind": "row", "children": [list(["divided": true, "paged": false])]], list(["paged": false])],
    ]
    XCTAssertEqual(cut.draw, try draw(never), "the very drawing of a list that never asked for pages")
    let tall = NotificationContentLimits.area(of: nine, userScale: 1) { _, _ in 900 }
    XCTAssertEqual(tall.fit, .init(scale: 1, points: 360, clipped: true), "under the cap of every other area")
  }

  func testTwoListsOfAContentHaveDifferentNamesAndTheSameContentTheSameOnes() throws {
    let tree: [String: Any] = ["kind": "column", "children": [list(), list()]]
    let keys = paged(try draw(tree)).map(\.key)
    XCTAssertEqual(Set(keys).count, 2)
    XCTAssertEqual(paged(try draw(tree, rows: 6)).map(\.key), keys)
  }

  func testAWidgetDesignThatSaysPagedIsNotRead() throws {
    let node = try JSONDecoder.widget().decode(WidgetNode.self, from: JSONSerialization.data(withJSONObject: list()))
    guard case .list(_, _, _, _, _, _, let box, _, _, _) = node else { return XCTFail("not a list") }
    XCTAssertNil(box.pagedKey)
  }

  func testAPagedListIsWrittenBackAsItWasRead() throws {
    let decoder = JSONDecoder.widget()
    decoder.userInfo[.widgetContent] = true
    let node = try decoder.decode(WidgetNode.self, from: JSONSerialization.data(withJSONObject: list()))
    let again = JSONDecoder.widget()
    again.userInfo[.widgetContent] = true
    XCTAssertEqual(try again.decode(WidgetNode.self, from: JSONEncoder().encode(node)), node)
  }

  // MARK: the hub's own vectors

  private struct Vectors: Decodable {
    struct Expected: Decodable {
      struct Pager: Decodable { let pages: [Int] }
      struct Plain: Decodable {
        let rowsDrawn: Int
        let moreText: String
      }
      let rows: Int
      let limit: Int
      let withPager: Pager
      let withoutPager: Plain
    }
    let expected: Expected
  }

  func testTheHubsVectorsDrawWhatTheHubExpects() throws {
    let url = try XCTUnwrap(Bundle.module.url(forResource: "paged-vectors", withExtension: "json", subdirectory: "Fixtures/content"))
    let data = try Data(contentsOf: url)
    let expected = try JSONDecoder().decode(Vectors.self, from: data).expected
    let document = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    func draw(_ text: (String) -> String) throws -> WidgetDraw {
      let body = try JSONSerialization.data(withJSONObject: XCTUnwrap(document["content"]))
      let edited = Data(text(String(decoding: body, as: UTF8.self)).utf8)
      return try NotificationContentWire.decode(edited).get().draw(languages: ["en"])
    }
    let list = try XCTUnwrap(paged(draw { $0 }).first)
    XCTAssertEqual(list.pages, ListPages(total: expected.rows, limit: expected.limit))
    XCTAssertEqual((0..<list.pages.count).map { list.pages.rows(on: $0).count }, expected.withPager.pages)
    let plain = try texts(draw { $0.replacingOccurrences(of: "\"paged\":true", with: "\"paged\":false") })
    XCTAssertEqual(plain.filter { $0.hasPrefix("Opening") }.count, expected.withoutPager.rowsDrawn)
    XCTAssertEqual(plain.last, expected.withoutPager.moreText)
  }
}
