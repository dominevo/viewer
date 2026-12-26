import XCTest

@testable import PushKitCore

/// The `content/<dlv>` answer (planning#1502): what is accepted, and every reason the WHOLE content is refused.
final class NotificationContentTests: XCTestCase {
  // MARK: builders

  private func text(_ value: String) -> [String: Any] { ["t": "text", "v": value] }
  private let leaf: [String: Any] = ["kind": "text", "text": "hello"]

  private func answer(
    tree: [String: Any]? = nil, records: [String: Any] = [:], collections: [String: Any] = [:], v: Int = 1,
    minRenderer: Int = 1
  ) -> Data {
    let document: [String: Any] = [
      "v": v, "minRenderer": minRenderer, "tree": tree ?? leaf, "data": ["records": records, "collections": collections],
    ]
    return try! JSONSerialization.data(withJSONObject: document)
  }

  private func refusal(_ body: Data, file: StaticString = #filePath, line: UInt = #line) -> ContentRefusal? {
    if case .failure(let reason) = NotificationContentWire.decode(body) { return reason }
    XCTFail("expected a refusal", file: file, line: line)
    return nil
  }

  private func column(_ children: [[String: Any]]) -> [String: Any] { ["kind": "column", "children": children] }

  private func fixture(_ name: String) throws -> NotificationContent {
    let body = try Fixtures.data("content/\(name).json")
    return try NotificationContentWire.decode(body).get()
  }

  /// Every string the draw tree shows, in order.
  private func shown(_ draw: WidgetDraw) -> [String] {
    switch draw {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.flatMap(shown)
    case .slot(_, let inner): return shown(inner)
    case .text(let value, _, _, _, _, _, _): return [value]
    default: return []
    }
  }

  // MARK: accepted

  func testTheCalendarFixturesDecodeToADesignWithNoSourceAndTheirOwnData() throws {
    for name in ["calendar-timed", "calendar-all-day", "calendar-digest", "calendar-timed-rtl", "calendar-digest-rtl"] {
      let content = try fixture(name)
      XCTAssertEqual(content.design.sources, [], name)
      XCTAssertNotNil(content.design.tree(for: .large), name)
    }
    let timed = try fixture("calendar-timed")
    XCTAssertEqual(timed.data.records["event"]?["title"], .text("Dentist"))
    XCTAssertEqual(timed.data.records["event"]?["color"], .color("#60a5fa"))
    XCTAssertEqual(timed.data.records["event"]?["hasPlace"], .flag(true))
  }

  func testTheTimedEventDrawsItsPlaceAndNotesAndTheAllDayOneLeavesThemOut() throws {
    let timed = shown(try fixture("calendar-timed").draw())
    XCTAssertEqual(timed, ["Dentist", "Today, 10:00 \u{2013} 11:00", "Room 2", "Bring the insurance card", "Family"])
    let allDay = shown(try fixture("calendar-all-day").draw())
    XCTAssertEqual(allDay, ["Recycling pickup", "Tomorrow, all day", "Home"])
  }

  func testTheDigestDrawsOneRowPerEventAndNeverMoreThanSix() throws {
    XCTAssertEqual(shown(try fixture("calendar-digest").draw()), ["Recycling pickup", "all day", "Dentist", "10:00", "Team meeting", "15:30"])
    let tree = try JSONSerialization.jsonObject(with: Fixtures.data("content/calendar-digest.json")) as! [String: Any]
    var many: [[String: Any]] = []
    for index in 0..<9 { many.append(["title": text("Event \(index)"), "when": text("\(index):00"), "color": ["t": "color", "v": "#4ade80"]]) }
    let body = answer(tree: tree["tree"] as? [String: Any], collections: ["digest.items": many])
    let drawn = shown(try NotificationContentWire.decode(body).get().draw())
    XCTAssertEqual(drawn.count, 12, "six rows of a title and a time")
    XCTAssertFalse(drawn.contains("Event 6"))
  }

  func testAFieldOfEveryTypeIsReadAsItsOwnType() throws {
    let record: [String: Any] = [
      "a": text("x"), "b": ["t": "number", "v": 2.5], "c": ["t": "flag", "v": true], "d": ["t": "ink", "v": "danger"],
      "e": ["t": "color", "v": "#aabbcc"], "f": ["t": "items", "v": [["n": text("row")]]],
    ]
    let data = try NotificationContentWire.decode(answer(records: ["r": record])).get().data
    XCTAssertEqual(data.records["r"]?["a"], .text("x"))
    XCTAssertEqual(data.records["r"]?["b"], .number(2.5))
    XCTAssertEqual(data.records["r"]?["c"], .flag(true))
    XCTAssertEqual(data.records["r"]?["d"], .ink(.danger))
    XCTAssertEqual(data.records["r"]?["e"], .color("#aabbcc"))
    XCTAssertEqual(data.records["r"]?["f"], .items([["n": .text("row")]]))
  }

  func testTheRendererAndVersionThisBuildReadsAreAccepted() {
    XCTAssertEqual(NotificationContentWire.rendererVersion, 2, "content renderers count apart from the widgets'; 2 reads `ask`")
    XCTAssertNil(refusalOrNil(answer(minRenderer: 1)), "a content without `ask` still names renderer 1")
    XCTAssertNil(refusalOrNil(answer(minRenderer: NotificationContentWire.rendererVersion)))
  }

  private func refusalOrNil(_ body: Data) -> ContentRefusal? {
    if case .failure(let reason) = NotificationContentWire.decode(body) { return reason }
    return nil
  }

  // MARK: refused, whole

  func testANewerVersionOrRendererIsRefused() {
    XCTAssertEqual(refusal(answer(v: 2)), .newerVersion)
    XCTAssertEqual(refusal(answer(minRenderer: NotificationContentWire.rendererVersion + 1)), .newerRenderer)
  }

  func testAnUnknownFieldTypeRefusesTheWholeContent() {
    for word in ["countdown", "series", "command", "controls", "future"] {
      let record: [String: Any] = ["ok": text("fine"), "bad": ["t": word, "v": "x"]]
      XCTAssertEqual(refusal(answer(records: ["r": record])), .unknownFieldType, word)
    }
    XCTAssertEqual(refusal(answer(collections: ["r.rows": [["bad": ["t": "timer", "v": 1]]]])), .unknownFieldType)
  }

  func testAFieldWhoseValueIsNotOfItsTypeIsRefused() {
    let cases: [[String: Any]] = [
      ["t": "flag", "v": "yes"], ["t": "number", "v": "3"], ["t": "text", "v": 3], ["t": "color", "v": "red"],
      ["t": "color", "v": "#12345"], ["t": "ink", "v": "data"], ["t": "ink", "v": "nonsense"], ["t": "items", "v": "x"],
      ["v": "no type"],
    ]
    for field in cases { XCTAssertEqual(refusal(answer(records: ["r": ["x": field]])), .badField, "\(field)") }
  }

  func testTheReservedDesignHeadIsRefusedAsARecordAndAsACollection() {
    XCTAssertEqual(refusal(answer(records: ["design": ["name": text("x")]])), .reservedHead)
    XCTAssertEqual(refusal(answer(collections: ["design.items": []])), .reservedHead)
  }

  func testNothingInteractiveIsEverDrawn() {
    let child = leaf
    let interactive: [[String: Any]] = [
      ["kind": "button", "action": "calendar.next", "child": child],
      ["kind": "button", "action": "device.run", "child": child],
      ["kind": "controls", "bind": "r.c"],
      ["kind": "image", "bind": "camera"],
      ["kind": "column", "linkBind": "event.link", "children": [child]],
      ["kind": "list", "of": "r.rows", "linkBind": "$.link", "item": child],
    ]
    for node in interactive {
      XCTAssertEqual(refusal(answer(tree: column([node]))), .interactiveNode, "\(node["kind"] ?? "")")
    }
    let deep = column([column([["kind": "button", "action": "calendar.next", "child": child]])])
    XCTAssertEqual(refusal(answer(tree: deep)), .interactiveNode, "a button below containers")
    let inList: [String: Any] = ["kind": "list", "of": "r.rows", "item": ["kind": "button", "action": "calendar.next", "child": child]]
    XCTAssertEqual(refusal(answer(tree: inList)), .interactiveNode, "a button in a list item")
  }

  func testAKindThisBuildCannotDrawOrThatNeedsASourceRefusesTheContent() {
    XCTAssertEqual(refusal(answer(tree: column([["kind": "hologram"]]))), .unsupportedNode)
    XCTAssertEqual(refusal(answer(tree: column([["kind": "value", "bind": "main"]]))), .needsSource)
    XCTAssertEqual(refusal(answer(tree: column([["kind": "sparkline", "bind": "main"]]))), .needsSource)
    XCTAssertEqual(refusal(answer(tree: column([["kind": "device-tile", "bind": "main"]]))), .needsSource)
  }

  func testATreePastTheBoundsIsRefusedNotCutAndDrawnHalf() {
    var deep: [String: Any] = leaf
    for _ in 0..<(WidgetBounds.maxDepth + 1) { deep = column([deep]) }
    XCTAssertEqual(refusal(answer(tree: deep)), .treeTooLarge)
    let wide = column((0...WidgetBounds.maxNodes).map { _ in leaf })
    XCTAssertEqual(refusal(answer(tree: wide)), .treeTooLarge)
  }

  func testAnAnswerThatIsNotAContentDocumentIsNamed() {
    XCTAssertEqual(refusal(Data("<html>".utf8)), .notJSON)
    XCTAssertEqual(refusal(Data(#"{"v":1,"minRenderer":1,"data":{"records":{},"collections":{}}}"#.utf8)), .noTree)
    XCTAssertEqual(refusal(Data(#"{"minRenderer":1}"#.utf8)), .badShape)
  }

  // MARK: size

  /// A valid answer padded with trailing whitespace to exactly `count` bytes.
  private func padded(to count: Int) -> Data {
    var body = answer()
    XCTAssertLessThan(body.count, count)
    body.append(Data(repeating: 0x20, count: count - body.count))
    return body
  }

  func testTheLimitIs64KBAndTheLastByteOfItIsStillRead() {
    XCTAssertEqual(NotificationContentLimits.maxBytes, 64 * 1024)
    XCTAssertNil(refusalOrNil(padded(to: NotificationContentLimits.maxBytes)))
    XCTAssertEqual(refusal(padded(to: NotificationContentLimits.maxBytes + 1)), .tooLarge)
  }

  func testAnOversizedAnswerIsRefusedBeforeAnyDecoding() {
    // Not even JSON: the size is judged first, so the reason is the size.
    XCTAssertEqual(refusal(Data(repeating: 0x7B, count: NotificationContentLimits.maxBytes + 1)), .tooLarge)
  }

  // MARK: limits

  func testTheHeightIsCappedByOneConstantAndSaysItWasCut() {
    let cap = NotificationContentLimits.maxHeight
    XCTAssertEqual(NotificationContentLimits.height(natural: 100, scale: 1), .init(points: 100, clipped: false))
    XCTAssertEqual(NotificationContentLimits.height(natural: cap, scale: 1), .init(points: cap, clipped: false))
    XCTAssertEqual(NotificationContentLimits.height(natural: cap + 1, scale: 1), .init(points: cap, clipped: true))
    XCTAssertEqual(NotificationContentLimits.height(natural: 200, scale: 2), .init(points: 400 > cap ? cap : 400, clipped: 400 > cap))
  }

  func testTheTextScaleNeverShrinksAndIsBounded() {
    XCTAssertEqual(NotificationContentLimits.textScale(0.5), 1)
    XCTAssertEqual(NotificationContentLimits.textScale(1.3), 1.3)
    XCTAssertEqual(NotificationContentLimits.textScale(9), NotificationContentLimits.maxTextScale)
  }

  // MARK: a child that cannot be read refuses the content (never an area drawn with a hole)

  func testAnElementTheDecoderCannotReadRefusesTheWholeContentInEveryPosition() {
    let broken: [String: Any] = ["nokind": 1]
    let cases: [(String, [String: Any])] = [
      ("a child", column([leaf, broken])),
      ("only child", column([broken])),
      ("a nested child", column([column([leaf, broken])])),
      ("a grid child", ["kind": "grid", "cols": 2, "children": [leaf, broken]]),
      ("children that is not a list", ["kind": "column", "children": "text"]),
      ("a child that is not an object", column([leaf, ["kind": 3]])),
      ("a list item", ["kind": "list", "of": "r.rows", "item": broken]),
      ("a list overflow", ["kind": "list", "of": "r.rows", "item": leaf, "overflow": broken]),
      ("a list empty", ["kind": "list", "of": "r.rows", "item": leaf, "empty": broken]),
      ("a gauge centre", ["kind": "gauge", "bind": "r.n", "center": broken]),
    ]
    for (name, tree) in cases { XCTAssertEqual(refusal(answer(tree: tree)), .badShape, name) }
  }

  func testAWellFormedTreeWithOptionalPartsAbsentOrNullIsStillRead() {
    let tree = column([
      ["kind": "list", "of": "r.rows", "item": leaf],
      ["kind": "gauge", "bind": "r.n"],
      ["kind": "column", "children": NSNull()],
      ["kind": "column"],
    ])
    XCTAssertNil(refusalOrNil(answer(tree: tree)))
  }

  func testTheWidgetDecoderKeepsDroppingAnUnreadableChildAsItAlwaysDid() throws {
    let body = Data(#"{"kind":"column","children":[{"kind":"text","text":"a"},{"nokind":1}]}"#.utf8)
    let decoder = JSONDecoder.widget()
    let node = try decoder.decode(WidgetNode.self, from: body)
    guard case .stack(_, _, _, _, let children) = node else { return XCTFail("not a column") }
    XCTAssertTrue(children.isEmpty)
    XCTAssertEqual((decoder.userInfo[.widgetGuard] as? WidgetDecodeGuard)?.malformed, 1)
  }

  // MARK: the shape of the answer

  func testAMissingOrWrongDataIsABadShapeAndOnlyAMissingTreeIsNoTree() {
    let tree = #""tree":{"kind":"text","text":"a"}"#
    let bodies = [
      "{\"v\":1,\(tree)}", "{\"v\":1,\(tree),\"data\":1}", "{\"v\":1,\(tree),\"data\":{}}",
      "{\"v\":1,\(tree),\"data\":{\"records\":{}}}", "{\"v\":1,\(tree),\"data\":{\"collections\":{}}}",
      "{\"v\":1,\(tree),\"data\":{\"records\":[],\"collections\":{}}}",
      "{\"v\":1,\(tree),\"data\":{\"records\":{},\"collections\":3}}",
      "{\"v\":1,\"tree\":5,\"data\":{\"records\":{},\"collections\":{}}}",
    ]
    for body in bodies { XCTAssertEqual(refusal(Data(body.utf8)), .badShape, body) }
    XCTAssertEqual(refusal(Data(#"{"v":1,"data":{}}"#.utf8)), .noTree)
  }

  // MARK: the card is the host's

  func testTheRootDrawsNoCardOfItsOwn() {
    let roots: [(String, [String: Any])] = [
      ("fill", ["kind": "column", "fill": "foreground", "children": [leaf]]),
      ("soft fill", ["kind": "row", "fill": "primary", "soft": true, "children": [leaf]]),
      ("fillBind", ["kind": "column", "fillBind": "r.c", "children": [leaf]]),
      ("outline", ["kind": "column", "outline": "muted", "children": [leaf]]),
      ("shape", ["kind": "column", "shape": "circle", "children": [leaf]]),
      ("a list root", ["kind": "list", "of": "r.rows", "fill": "muted", "item": leaf]),
      ("a tagged root", ["kind": "column", "fill": "muted", "priority": 3, "children": [leaf]]),
    ]
    for (name, root) in roots { XCTAssertEqual(refusal(answer(tree: root)), .rootBox, name) }
    XCTAssertNil(refusalOrNil(answer(tree: ["kind": "column", "pad": "l", "grow": true, "children": [leaf]])), "padding is the content's")
    XCTAssertNil(refusalOrNil(answer(tree: column([["kind": "column", "fill": "muted", "children": [leaf]]]))), "a bar inside is fine")
  }

  // MARK: divider and divided

  private func draws(_ draw: WidgetDraw) -> [String] {
    switch draw {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.flatMap(draws)
    case .slot(_, let inner): return draws(inner)
    case .text(let value, _, _, _, _, _, _): return [value]
    case .divider(let axis): return ["--\(axis == .row ? "v" : "h")"]
    default: return []
    }
  }

  private func rows(_ count: Int) -> [[String: Any]] { (0..<count).map { ["n": text("r\($0)"), "on": ["t": "flag", "v": $0 != 1]] } }

  private func divided(_ extra: [String: Any] = [:], rows data: [[String: Any]]) throws -> [String] {
    var list: [String: Any] = ["kind": "list", "of": "r.rows", "limit": 3, "divided": true, "item": ["kind": "text", "bind": "$.n"]]
    list.merge(extra) { _, new in new }
    return draws(try NotificationContentWire.decode(answer(tree: list, collections: ["r.rows": data])).get().draw())
  }

  func testADividedListDrawsALineBetweenItemsAndNeverAtEitherEnd() throws {
    XCTAssertEqual(try divided(rows: rows(1)), ["r0"])
    XCTAssertEqual(try divided(rows: rows(2)), ["r0", "--h", "r1"])
    XCTAssertEqual(try divided(rows: rows(3)), ["r0", "--h", "r1", "--h", "r2"])
  }

  func testNoLineForAnItemPastTheLimitOrHiddenAndNoneBeforeTheOverflowMark() throws {
    XCTAssertEqual(try divided(rows: rows(5)), ["r0", "--h", "r1", "--h", "r2"], "two rows are beyond the limit")
    let hidden = ["showIf": "$.on", "kind": "column", "children": [["kind": "text", "bind": "$.n"]]] as [String: Any]
    XCTAssertEqual(try divided(["item": hidden], rows: rows(3)), ["r0", "--h", "r2"], "the hidden middle item leaves no line")
    XCTAssertEqual(
      try divided(["limit": 3, "overflow": ["kind": "text", "bind": "$.moreText"]], rows: rows(6)), ["r0", "--h", "r1", "+4"])
    XCTAssertEqual(try divided(["divided": false], rows: rows(2)), ["r0", "r1"])
  }

  func testADividerIsAContentKindAndAWidgetStillReadsItAsUnknown() throws {
    let tree = column([leaf, ["kind": "divider"], leaf])
    XCTAssertEqual(draws(try NotificationContentWire.decode(answer(tree: tree)).get().draw()), ["hello", "--h", "hello"])
    let row: [String: Any] = ["kind": "row", "children": [leaf, ["kind": "divider", "priority": 2], leaf]]
    XCTAssertEqual(draws(try NotificationContentWire.decode(answer(tree: row)).get().draw()), ["hello", "--v", "hello"])
    // The widget path: no content flag, so both are what an unknown kind and an unknown field always were.
    let widget = try JSONDecoder.widget().decode(WidgetNode.self, from: JSONSerialization.data(withJSONObject: tree))
    guard case .stack(_, _, _, _, let children) = widget else { return XCTFail("not a column") }
    XCTAssertEqual(children[1], .unsupported("divider"))
    let list: [String: Any] = ["kind": "list", "of": "r.rows", "divided": true, "item": leaf]
    let plain = try JSONDecoder.widget().decode(WidgetNode.self, from: JSONSerialization.data(withJSONObject: list))
    guard case .list(_, _, _, _, _, _, let box, _, _, _) = plain else { return XCTFail("not a list") }
    XCTAssertFalse(box.divided)
  }

  func testADividerAddsNothingToWhatTheTreeRefuses() {
    XCTAssertEqual(refusal(answer(tree: column([["kind": "divider"], ["kind": "button", "action": "calendar.next", "child": leaf]]))), .interactiveNode)
  }

  // MARK: limits that are not numbers

  func testAHeightOrWidthThatIsNotAFinitePositiveNumberIsClampedNotPropagated() {
    let none = NotificationContentLimits.Fit(points: 0, clipped: false)
    for natural: Double in [.nan, 0, -5, -.infinity] {
      XCTAssertEqual(NotificationContentLimits.height(natural: natural, scale: 1), none, "\(natural)")
    }
    XCTAssertEqual(NotificationContentLimits.height(natural: .infinity, scale: 1), .init(points: NotificationContentLimits.maxHeight, clipped: true))
    for scale: Double in [.nan, -.infinity, 0, -3] {
      XCTAssertEqual(NotificationContentLimits.height(natural: 100, scale: scale), .init(points: 100, clipped: false), "\(scale)")
    }
    XCTAssertEqual(NotificationContentLimits.height(natural: 100, scale: .infinity).points, 200)
    XCTAssertEqual(NotificationContentLimits.textScale(.nan), 1)
    XCTAssertEqual(NotificationContentLimits.textScale(.infinity), NotificationContentLimits.maxTextScale)
    for width: Double in [.nan, 0, -1, .infinity, -.infinity] {
      XCTAssertEqual(NotificationContentLimits.layoutWidth(width), NotificationContentLimits.fallbackWidth, "\(width)")
    }
    XCTAssertEqual(NotificationContentLimits.layoutWidth(nil), NotificationContentLimits.fallbackWidth)
    XCTAssertEqual(NotificationContentLimits.layoutWidth(390), 390)
  }

  // MARK: depth

  func testAVeryDeepTreeIsRefusedByTheBoundAndNeverReachesTheEngine() {
    var deep: [String: Any] = leaf
    for _ in 0..<200 { deep = column([deep]) }
    XCTAssertEqual(refusal(answer(tree: deep)), .treeTooLarge)
    // Past the JSON parser's own nesting limit the answer is not a document at all: refused, not a crash.
    var absurd = String(repeating: #"{"kind":"column","children":["#, count: 5000)
    absurd += String(repeating: "]}", count: 5000)
    XCTAssertNotNil(refusalOrNil(Data(absurd.utf8)))
  }
}
