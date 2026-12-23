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
    case .text(let value, _, _, _, _, _): return [value]
    default: return []
    }
  }

  // MARK: accepted

  func testTheCalendarFixturesDecodeToADesignWithNoSourceAndTheirOwnData() throws {
    for name in ["calendar-timed", "calendar-all-day", "calendar-digest"] {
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
    XCTAssertNil(refusalOrNil(answer(minRenderer: WidgetDesign.rendererVersion)))
  }

  private func refusalOrNil(_ body: Data) -> ContentRefusal? {
    if case .failure(let reason) = NotificationContentWire.decode(body) { return reason }
    return nil
  }

  // MARK: refused, whole

  func testANewerVersionOrRendererIsRefused() {
    XCTAssertEqual(refusal(answer(v: 2)), .newerVersion)
    XCTAssertEqual(refusal(answer(minRenderer: WidgetDesign.rendererVersion + 1)), .newerRenderer)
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
}
