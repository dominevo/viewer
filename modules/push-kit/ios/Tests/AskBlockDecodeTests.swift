import XCTest

@testable import PushKitCore

/// The optional `ask` of a `content/<dlv>` answer (planning#1504): what content renderer 2 accepts, and that a bad block
/// refuses the WHOLE content (the notification then shows title and text).
final class AskBlockDecodeTests: XCTestCase {
  // MARK: builders

  private func choice(_ id: String, _ text: String = "word") -> [String: Any] { ["id": id, "text": text] }

  private func step(_ id: String = "s1", correct: String? = "a", change: (inout [String: Any]) -> Void = { _ in }) -> [String: Any] {
    var step: [String: Any] = [
      "id": id, "prompt": "What does it mean?", "subject": "das Haus", "choices": [choice("a"), choice("b")],
    ]
    if let correct { step["correct"] = correct }
    change(&step)
    return step
  }

  private func ask(steps: [[String: Any]]? = nil, titles: [String]? = nil, change: (inout [String: Any]) -> Void = { _ in }) -> [String: Any] {
    let list = steps ?? [step()]
    var block: [String: Any] = [
      "kind": "pick-one", "steps": list, "labels": ["next": "Next", "finish": "See the result"],
      "end": ["titles": titles ?? (0...list.count).map { "\($0) right" }, "open": "Continue"],
    ]
    change(&block)
    return block
  }

  private func body(_ ask: Any?, minRenderer: Int = 2) -> Data {
    var document: [String: Any] = [
      "v": 1, "minRenderer": minRenderer, "tree": ["kind": "text", "text": "hello"],
      "data": ["records": [String: Any](), "collections": [String: Any]()],
    ]
    if let ask { document["ask"] = ask }
    return try! JSONSerialization.data(withJSONObject: document)
  }

  private func refusal(_ ask: Any, file: StaticString = #filePath, line: UInt = #line) -> ContentRefusal? {
    if case .failure(let reason) = NotificationContentWire.decode(body(ask)) { return reason }
    XCTFail("expected a refusal", file: file, line: line)
    return nil
  }

  private func accepted(_ ask: Any, file: StaticString = #filePath, line: UInt = #line) -> AskBlock? {
    switch NotificationContentWire.decode(body(ask)) {
    case .success(let content): return content.ask
    case .failure(let reason):
      XCTFail("refused: \(reason.rawValue)", file: file, line: line)
      return nil
    }
  }

  private func text(_ count: Int) -> String { String(repeating: "x", count: count) }

  // MARK: versions

  func testThisBuildIsContentRendererTwoAndRefusesThree() {
    XCTAssertEqual(NotificationContentWire.rendererVersion, 2)
    XCTAssertNotNil(accepted(ask()))
    if case .failure(let reason) = NotificationContentWire.decode(body(ask(), minRenderer: 3)) {
      XCTAssertEqual(reason, .newerRenderer)
    } else {
      XCTFail("renderer 3 is not this build")
    }
  }

  func testAContentWithoutAskIsWhatItWasBefore() throws {
    let plain = try NotificationContentWire.decode(body(nil, minRenderer: 1)).get()
    XCTAssertNil(plain.ask)
    let calendar = try NotificationContentWire.decode(try Fixtures.data("content/calendar-timed.json")).get()
    XCTAssertNil(calendar.ask)
    XCTAssertEqual(calendar.data.records["event"]?["title"], .text("Dentist"))
  }

  // MARK: the fixtures

  func testTheContractExampleDecodesWholeWithItsTree() throws {
    let content = try NotificationContentWire.decode(try Fixtures.data("content/ask-word-and-preposition.json")).get()
    XCTAssertEqual(content.data.records["practice"]?["due"], .text("12 words to review"))
    let block = try XCTUnwrap(content.ask)
    XCTAssertEqual(block.steps.map(\.id), ["w:haus", "p:warten-auf"])
    XCTAssertEqual(block.steps[0].prompt, "What does it mean?")
    XCTAssertEqual(block.steps[0].subject, "das Haus")
    XCTAssertEqual(block.steps[0].progress, "1 of 2")
    XCTAssertEqual(block.steps[0].choices, [AskChoice(id: "a", text: "la strada"), AskChoice(id: "b", text: "la casa"), AskChoice(id: "c", text: "il cane")])
    XCTAssertEqual(block.steps[0].correct, "b")
    XCTAssertNil(block.steps[0].reveal)
    XCTAssertEqual(block.steps[1].reveal, "Ich warte auf den Bus.")
    XCTAssertEqual(block.nextLabel, "Next")
    XCTAssertEqual(block.finishLabel, "See the result")
    XCTAssertEqual(block.endTitles, ["0 of 2 right", "1 of 2 right", "2 of 2 right"])
    XCTAssertEqual(block.openLabel, "Continue the review")
  }

  func testTheWordAndThePrepositionFixturesDecode() throws {
    let word = try XCTUnwrap(NotificationContentWire.decode(try Fixtures.data("content/ask-word.json")).get().ask)
    XCTAssertEqual(word.steps.map(\.id), ["w:haus"])
    XCTAssertEqual(word.endTitles.count, 2)
    let preposition = try XCTUnwrap(NotificationContentWire.decode(try Fixtures.data("content/ask-preposition.json")).get().ask)
    XCTAssertEqual(preposition.steps.map(\.subject), ["Ich warte ___ den Bus."])
    XCTAssertEqual(preposition.steps[0].reveal, "Ich warte auf den Bus.")
  }

  // MARK: accepted edges

  func testTheLimitsThemselvesAreAccepted() {
    let steps = (0..<10).map { index in
      step(text(63) + "\(index)") {
        $0["prompt"] = self.text(80)
        $0["subject"] = self.text(200)
        $0["progress"] = self.text(24)
        $0["reveal"] = self.text(200)
        $0["choices"] = ["a", "b", "c", self.text(16)].map { self.choice($0, self.text(60)) }
      }
    }
    let block = accepted(
      ask(steps: steps, titles: (0...10).map { _ in text(80) }) {
        $0["labels"] = ["next": self.text(24), "finish": self.text(24)]
        $0["end"] = ["titles": (0...10).map { _ in self.text(80) }, "open": self.text(40)]
      })
    XCTAssertEqual(block?.steps.count, 10)
    XCTAssertEqual(block?.steps[0].choices.count, 4)
  }

  func testAStepWithoutCorrectIsAPlainChoiceAndTheBlockHasOneTitle() {
    let block = accepted(ask(steps: [step(correct: nil)], titles: ["Thanks"]) { $0["end"] = ["titles": ["Thanks"]] })
    XCTAssertEqual(block?.steps[0].correct, nil)
    XCTAssertEqual(block?.isScored, false)
    XCTAssertEqual(block?.endTitles, ["Thanks"])
    XCTAssertNil(block?.openLabel)
  }

  func testOptionalFieldsMayBeAbsent() {
    let block = accepted(ask())
    XCTAssertNil(block?.steps[0].progress)
    XCTAssertNil(block?.steps[0].reveal)
  }

  // MARK: refused

  func testABlockThatIsNotAnObjectOrOfAnotherKindRefusesTheContent() {
    XCTAssertEqual(refusal(NSNull()), .badAsk)
    XCTAssertEqual(refusal("pick-one"), .badAsk)
    XCTAssertEqual(refusal([ask()]), .badAsk)
    XCTAssertEqual(refusal(ask { $0["kind"] = "pick-many" }), .badAsk)
    XCTAssertEqual(refusal(ask { $0["kind"] = nil }), .badAsk)
  }

  func testAKeyTheContractDoesNotHaveRefuses() {
    XCTAssertEqual(refusal(ask { $0["extra"] = 1 }), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["hint"] = "x" }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["choices"] = [["id": "a", "text": "x", "icon": "y"], self.choice("b")] }])), .badAsk)
    XCTAssertEqual(refusal(ask { $0["labels"] = ["next": "a", "finish": "b", "back": "c"] }), .badAsk)
    XCTAssertEqual(refusal(ask { $0["end"] = ["titles": ["a", "b"], "close": "c"] }), .badAsk)
  }

  func testTheNumberOfStepsIsOneToTen() {
    XCTAssertEqual(refusal(ask(steps: [], titles: ["a"])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: (0..<11).map { step("s\($0)") })), .badAsk)
    XCTAssertEqual(refusal(ask { $0["steps"] = "many" }), .badAsk)
    XCTAssertEqual(refusal(ask { $0["steps"] = ["s1"] }), .badAsk)
  }

  func testAStepIdIsBoundedPlainAndUnique() {
    XCTAssertEqual(refusal(ask(steps: [step("")])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step(text(65))])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step("a b")])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step("a/b")])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step("é")])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["id"] = 7 }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step("same"), step("same")])), .badAsk)
    XCTAssertNotNil(accepted(ask(steps: [step("w:haus|1._-Z")])))
  }

  func testTheTextsOfAStepAreBounded() {
    XCTAssertEqual(refusal(ask(steps: [step { $0["prompt"] = self.text(81) }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["prompt"] = nil }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["subject"] = self.text(201) }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["subject"] = 3 }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["progress"] = self.text(25) }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["progress"] = NSNull() }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["reveal"] = self.text(201) }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["reveal"] = true }])), .badAsk)
  }

  func testAStepHasTwoToFourDistinctBoundedChoices() {
    XCTAssertEqual(refusal(ask(steps: [step { $0["choices"] = [self.choice("a")] }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["choices"] = ["a", "b", "c", "d", "e"].map { self.choice($0) } }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["choices"] = [self.choice("a"), self.choice("a")] }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["choices"] = [self.choice(""), self.choice("b")] }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["choices"] = [self.choice(self.text(17)), self.choice("a")] }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["choices"] = [self.choice("a", self.text(61)), self.choice("b")] }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["choices"] = [["id": "a"], self.choice("b")] }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["choices"] = ["a", "b"] }])), .badAsk)
  }

  func testCorrectMustBeOneOfTheChoices() {
    XCTAssertEqual(refusal(ask(steps: [step(correct: "z")])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["correct"] = 1 }])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step { $0["correct"] = NSNull() }])), .badAsk)
  }

  // MARK: a text a person must read is not empty (the hub's schema refuses the same)

  private let blanks = ["", " ", " \n\t "]

  func testAnEmptyOrBlankPromptRefuses() {
    for blank in blanks { XCTAssertEqual(refusal(ask(steps: [step { $0["prompt"] = blank }])), .badAsk, "[\(blank.count)]") }
  }

  func testAnEmptyOrBlankSubjectRefuses() {
    for blank in blanks { XCTAssertEqual(refusal(ask(steps: [step { $0["subject"] = blank }])), .badAsk, "[\(blank.count)]") }
  }

  func testAnEmptyOrBlankChoiceRefuses() {
    for blank in blanks {
      XCTAssertEqual(refusal(ask(steps: [step { $0["choices"] = [self.choice("a"), self.choice("b", blank)] }])), .badAsk, "[\(blank.count)]")
    }
  }

  func testAnEmptyOrBlankNextLabelRefuses() {
    for blank in blanks {
      XCTAssertEqual(refusal(ask { $0["labels"] = ["next": blank, "finish": "See the result"] }), .badAsk, "[\(blank.count)]")
    }
  }

  func testAnEmptyOrBlankFinishLabelRefuses() {
    for blank in blanks {
      XCTAssertEqual(refusal(ask { $0["labels"] = ["next": "Next", "finish": blank] }), .badAsk, "[\(blank.count)]")
    }
  }

  func testAnEmptyOrBlankEndTitleRefuses() {
    for blank in blanks { XCTAssertEqual(refusal(ask(titles: ["0 right", blank])), .badAsk, "[\(blank.count)]") }
  }

  func testAnEmptyOrBlankOpenLabelRefuses() {
    for blank in blanks {
      XCTAssertEqual(refusal(ask { $0["end"] = ["titles": ["0 right", "1 right"], "open": blank] }), .badAsk, "[\(blank.count)]")
    }
  }

  func testAnEmptyOrBlankProgressRefuses() {
    for blank in blanks { XCTAssertEqual(refusal(ask(steps: [step { $0["progress"] = blank }])), .badAsk, "[\(blank.count)]") }
  }

  func testAnEmptyOrBlankRevealRefuses() {
    for blank in blanks { XCTAssertEqual(refusal(ask(steps: [step { $0["reveal"] = blank }])), .badAsk, "[\(blank.count)]") }
  }

  func testATextWithSpaceAroundItIsKeptAsSent() throws {
    let content = try NotificationContentWire.decode(body(ask(steps: [step { $0["subject"] = " das Haus " }]))).get()
    XCTAssertEqual(content.ask?.steps.first?.subject, " das Haus ")
  }

  func testTheLabelsAreBothThereAndBounded() {
    XCTAssertEqual(refusal(ask { $0["labels"] = nil }), .badAsk)
    XCTAssertEqual(refusal(ask { $0["labels"] = ["next": "Next"] }), .badAsk)
    XCTAssertEqual(refusal(ask { $0["labels"] = ["next": self.text(25), "finish": "x"] }), .badAsk)
    XCTAssertEqual(refusal(ask { $0["labels"] = ["next": "x", "finish": self.text(25)] }), .badAsk)
  }

  func testTheEndTitlesAreOnePerPossibleScore() {
    XCTAssertEqual(refusal(ask(titles: ["only one"])), .badAsk, "a scored step needs steps + 1 titles")
    XCTAssertEqual(refusal(ask(titles: ["a", "b", "c"])), .badAsk)
    XCTAssertEqual(refusal(ask(steps: [step(correct: nil)], titles: ["a", "b"])), .badAsk, "no scored step: one title")
    XCTAssertEqual(refusal(ask(steps: [step("s1"), step("s2", correct: nil)], titles: ["a", "b"])), .badAsk)
    XCTAssertNotNil(accepted(ask(steps: [step("s1"), step("s2", correct: nil)], titles: ["a", "b", "c"])))
    XCTAssertEqual(refusal(ask(titles: ["a", text(81)])), .badAsk)
    XCTAssertEqual(refusal(ask { $0["end"] = ["titles": ["a", 2]] }), .badAsk)
    XCTAssertEqual(refusal(ask { $0["end"] = ["titles": ["a", "b"], "open": self.text(41)] }), .badAsk)
    XCTAssertEqual(refusal(ask { $0["end"] = nil }), .badAsk)
  }

  func testLengthsCountAsTheHubCountsThem() {
    // The hub's judge counts UTF-16 units: an astral character is two.
    let astral = String(repeating: "\u{1F600}", count: 12)
    XCTAssertNotNil(accepted(ask(steps: [step { $0["progress"] = astral }])))
    XCTAssertEqual(refusal(ask(steps: [step { $0["progress"] = astral + "x" }])), .badAsk)
  }

  func testATreeRefusalStillRefusesAndABadAskNeverLeavesAHalfContent() {
    var document: [String: Any] = [
      "v": 1, "minRenderer": 2, "tree": ["kind": "button", "title": "x"],
      "data": ["records": [String: Any](), "collections": [String: Any]()],
    ]
    document["ask"] = ask()
    let data = try! JSONSerialization.data(withJSONObject: document)
    if case .success = NotificationContentWire.decode(data) { XCTFail("an interactive tree is refused with or without ask") }
  }
}
