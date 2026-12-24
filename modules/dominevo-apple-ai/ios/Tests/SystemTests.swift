import XCTest

@testable import DominevoAppleAiCore
@testable import DominevoAppleAiSystem

/// The facade, over fakes: no framework is touched.
final class EngineTests: XCTestCase {
  private func engine(_ scripts: Script..., translation: FakeTranslationBackend? = nil) -> (AppleAiEngine, FakeModelBackend) {
    let backend = FakeModelBackend(.snapshots(["ok"]))
    backend.scripts = scripts
    let translator = translation.map { AppleAiTranslator(backend: $0) }
    return (AppleAiEngine(model: AppleAiModelRunner(backend: backend), translator: translator), backend)
  }

  private let generate: [String: Any] = ["verb": "generate", "prompt": "Describe the Kitchen.", "maxOutputChars": 100]

  func testWithNoEngineEveryStatusSaysSoAndEveryRunIsNotSupported() async {
    let engine = AppleAiEngine(model: nil, translator: nil)
    XCTAssertEqual(engine.modelStatus()["state"] as? String, "unsupported-os")
    let translator = await engine.translatorStatus()
    XCTAssertEqual(translator["state"] as? String, "unsupported-os")
    let run = await engine.runModel(id: "a", request: generate) { _ in }
    XCTAssertEqual(run["code"] as? String, "not-supported")
    let translated = await engine.translate(id: "b", request: ["texts": ["Good morning"], "from": "en", "to": "it"])
    XCTAssertEqual(translated["code"] as? String, "not-supported")
  }

  func testARunAnswersItsTextAndHandsEachSnapshotOut() async {
    let (engine, _) = engine(.snapshots(["The", "The Kitchen"]))
    let seen = Texts()
    let stream: [String: Any] = ["verb": "stream", "prompt": "Describe the Kitchen.", "maxOutputChars": 100]
    let outcome = await engine.runModel(id: "a", request: stream) { seen.add($0) }
    XCTAssertEqual(outcome["status"] as? String, "done")
    XCTAssertEqual(outcome["text"] as? String, "The Kitchen")
    XCTAssertEqual(seen.all, ["The", "The Kitchen"])
    XCTAssertEqual(engine.liveRuns, 0)
  }

  func testARequestThatDoesNotParseOpensNoSession() async {
    let (engine, backend) = engine(.snapshots(["never"]))
    let outcome = await engine.runModel(id: "a", request: ["verb": "generate"]) { _ in }
    XCTAssertEqual(outcome["status"] as? String, "failed")
    XCTAssertEqual(outcome["code"] as? String, "bad-request")
    let translated = await engine.translate(id: "b", request: ["texts": "Good morning"])
    XCTAssertEqual(translated["code"] as? String, "not-supported")
    XCTAssertTrue(backend.sessions.isEmpty)
  }

  func testCancelByIdEndsThatRun() async {
    let (engine, backend) = engine(.hangAfter("The"))
    let request = generate
    let run = Task { await engine.runModel(id: "a", request: request) { _ in } }
    _ = await until { backend.sessions.first?.started.isSet == true }
    engine.cancel(id: "a")
    let outcome = await run.value
    XCTAssertEqual(outcome["code"] as? String, "cancelled")
  }

  /// What the module's `OnDestroy` relies on: after it the model is free for the next JavaScript.
  func testCancelAllEndsALiveRunAndFreesTheModel() async {
    let (engine, backend) = engine(.hangAfter("The"), .snapshots(["again"]))
    let request = generate
    let run = Task { await engine.runModel(id: "a", request: request) { _ in } }
    _ = await until { backend.sessions.first?.started.isSet == true }
    engine.cancelAll()
    let outcome = await run.value
    XCTAssertEqual(outcome["code"] as? String, "cancelled")
    XCTAssertEqual(engine.liveRuns, 0)
    let next = await engine.runModel(id: "b", request: request) { _ in }
    XCTAssertEqual(next["text"] as? String, "again")
  }

  /// The module's `OnDestroy`: a run it dispatched just before reaches the engine only afterwards.
  func testARunThatArrivesAfterItsSideWasClosedOpensNoSessionAndTheNextSideRuns() async {
    let (engine, backend) = engine(.snapshots(["never"]), .snapshots(["again"]))
    let gone = AppleAiRunOwner()
    engine.close(gone)
    let late = await engine.runModel(id: "a", owner: gone, request: generate) { _ in }
    XCTAssertEqual(late["code"] as? String, "cancelled")
    XCTAssertTrue(backend.sessions.isEmpty)
    XCTAssertEqual(engine.liveRuns, 0)
    let next = await engine.runModel(id: "b", owner: AppleAiRunOwner(), request: generate) { _ in }
    XCTAssertEqual(next["status"] as? String, "done")
  }

  /// The helper the tests above lean on: a cancel that never comes must fail a test, not hang the suite.
  func testAHangingSessionThatIsNeverCancelledFailsInBoundedTime() async {
    let bound = FakeSession.hangBound
    let report = FakeSession.onNeverCancelled
    let reported = Flag()
    FakeSession.hangBound = 0.05
    FakeSession.onNeverCancelled = { reported.set() }
    defer {
      FakeSession.hangBound = bound
      FakeSession.onNeverCancelled = report
    }
    let (engine, _) = engine(.hangAfter("The"))
    let request = generate
    let began = Date()
    let outcome = await engine.runModel(id: "a", request: request) { _ in }
    XCTAssertTrue(reported.isSet, "the session did not report that no cancel came")
    XCTAssertEqual(outcome["status"] as? String, "failed")
    XCTAssertNotEqual(outcome["code"] as? String, "cancelled")
    XCTAssertLessThan(Date().timeIntervalSince(began), 2)
    XCTAssertEqual(engine.liveRuns, 0)
  }

  func testTranslationGoesThroughTheTranslatorAndAMissingPairSaysSo() async {
    let translation = FakeTranslationBackend()
    translation.installed = ["en>it"]
    let (engine, _) = engine(.snapshots(["ok"]), translation: translation)
    let status = await engine.translatorStatus()
    XCTAssertEqual(status["state"] as? String, "available")
    let done = await engine.translate(id: "a", request: ["texts": ["Good morning"], "from": "en", "to": "it"])
    XCTAssertEqual(done["texts"] as? [String], ["[Good morning]"])
    let missing = await engine.translate(id: "b", request: ["texts": ["Good morning"], "from": "en", "to": "de"])
    XCTAssertEqual(missing["code"] as? String, "language-missing")
  }
}

#if canImport(FoundationModels)
import FoundationModels

/// The schema the framework is handed, read back through its own encoding (it is `Codable` as a JSON Schema).
@available(iOS 26.0, macOS 26.0, *)
final class GuidedSchemaTests: XCTestCase {
  private func encoded(_ schema: AppleAiSchema) throws -> [String: Any] {
    let guided = try GenerationSchema(root: AppleGuidedSchema.map(schema, name: "answer"), dependencies: [])
    let object = try JSONSerialization.jsonObject(with: JSONEncoder().encode(guided))
    return try XCTUnwrap(object as? [String: Any])
  }

  private func property(_ name: String, of schema: [String: Any]) throws -> [String: Any] {
    let properties = try XCTUnwrap(schema["properties"] as? [String: Any])
    return try XCTUnwrap(properties[name] as? [String: Any])
  }

  private func object(_ properties: [AppleAiSchemaProperty]) -> AppleAiSchema {
    .object(description: "A note.", properties: properties)
  }

  private func field(_ name: String, _ schema: AppleAiSchema, optional: Bool = false) -> AppleAiSchemaProperty {
    AppleAiSchemaProperty(name: name, schema: schema, isOptional: optional)
  }

  func testEveryCaseHasItsConstruct() throws {
    guard #available(iOS 26.0, macOS 26.0, *) else { throw XCTSkip("needs the 26 frameworks") }
    let schema = try encoded(
      object([
        field("title", .string(description: "A title.", constant: nil, maxLength: nil)),
        field("kind", .string(description: nil, constant: "note", maxLength: nil), optional: true),
        field("level", .choice(description: nil, values: ["low", "high"])),
        field("count", .integer(description: nil, minimum: 1, maximum: 5)),
        field("score", .number(description: nil, minimum: 0, maximum: 1)),
        field("urgent", .boolean(description: "Needs attention.")),
        field("rooms", .array(description: nil, items: .string(description: nil, constant: nil, maxLength: nil), minItems: 1, maxItems: 3)),
        field("place", object([field("room", .string(description: nil, constant: nil, maxLength: nil))])),
      ]))
    XCTAssertEqual(schema["type"] as? String, "object")
    XCTAssertEqual(schema["description"] as? String, "A note.")
    XCTAssertEqual(Set(try XCTUnwrap(schema["required"] as? [String])), ["title", "level", "count", "score", "urgent", "rooms", "place"])
    XCTAssertEqual(try property("title", of: schema)["description"] as? String, "A title.")
    XCTAssertEqual(try property("kind", of: schema)["enum"] as? [String], ["note"])
    let count = try property("count", of: schema)
    XCTAssertEqual(count["type"] as? String, "integer")
    XCTAssertEqual(count["minimum"] as? Int, 1)
    XCTAssertEqual(count["maximum"] as? Int, 5)
    let score = try property("score", of: schema)
    XCTAssertEqual(score["type"] as? String, "number")
    XCTAssertEqual(score["maximum"] as? Double, 1)
    XCTAssertEqual(try property("urgent", of: schema)["type"] as? String, "boolean")
    XCTAssertEqual(try property("urgent", of: schema)["description"] as? String, "Needs attention.")
    let rooms = try property("rooms", of: schema)
    XCTAssertEqual(rooms["type"] as? String, "array")
    XCTAssertEqual(rooms["minItems"] as? Int, 1)
    XCTAssertEqual(rooms["maxItems"] as? Int, 3)
    // A choice and a nested object are named schemas: each under its path, the choice with both values.
    let text = String(decoding: try JSONEncoder().encode(GenerationSchema(root: AppleGuidedSchema.map(object([
      field("level", .choice(description: nil, values: ["low", "high"])),
      field("place", object([field("room", .string(description: nil, constant: nil, maxLength: nil))])),
    ]), name: "answer"), dependencies: [])), as: UTF8.self)
    for expected in ["answer.level", "\"low\"", "\"high\"", "answer.place", "\"room\""] {
      XCTAssertTrue(text.contains(expected), "missing \(expected)")
    }
  }

  func testALongestLengthIsToldOnTheProperty() throws {
    let schema = try encoded(
      object([
        field("title", .string(description: "A title.", constant: nil, maxLength: 40)),
        field("code", .string(description: nil, constant: nil, maxLength: 8)),
      ]))
    XCTAssertEqual(try property("title", of: schema)["description"] as? String, "A title. At most 40 characters.")
    XCTAssertEqual(try property("code", of: schema)["description"] as? String, "At most 8 characters.")
  }

  /// An item is not a property and has no description of its own: its bound is told on the array.
  func testALongestLengthOfArrayItemsIsToldOnTheArray() throws {
    let short = AppleAiSchema.string(description: nil, constant: nil, maxLength: 6)
    let schema = try encoded(
      object([
        field("tags", .array(description: "Tags.", items: short, minItems: nil, maxItems: 4)),
        field("words", .array(description: nil, items: .string(description: "A word.", constant: nil, maxLength: 6), minItems: nil, maxItems: nil)),
        field("grid", .array(description: nil, items: .array(description: nil, items: short, minItems: nil, maxItems: nil), minItems: nil, maxItems: nil)),
        field("plain", .array(description: "Rooms.", items: .string(description: nil, constant: nil, maxLength: nil), minItems: nil, maxItems: nil)),
      ]))
    XCTAssertEqual(try property("tags", of: schema)["description"] as? String, "Tags. Each item is at most 6 characters.")
    XCTAssertEqual(try property("words", of: schema)["description"] as? String, "Each item: A word. Each item is at most 6 characters.")
    XCTAssertEqual(try property("grid", of: schema)["description"] as? String, "Each item is at most 6 characters.")
    XCTAssertEqual(try property("plain", of: schema)["description"] as? String, "Rooms.")
  }
}

/// The conversation as the framework's own entries. No model is asked.
@available(iOS 26.0, macOS 26.0, *)
final class TranscriptTests: XCTestCase {
  /// One line per entry: who, and what.
  private func lines(_ entries: some Sequence<Transcript.Entry>) -> [String] {
    func text(_ segments: [Transcript.Segment]) -> String {
      segments.map { segment in
        if case .text(let part) = segment { return part.content }
        return "?"
      }.joined(separator: "|")
    }
    return entries.map { entry in
      switch entry {
      case .instructions(let value): return "instructions: \(text(value.segments))"
      case .prompt(let value): return "prompt: \(text(value.segments))"
      case .response(let value): return "response: \(text(value.segments))"
      default: return "?"
      }
    }
  }

  func testEachTurnIsItsEntryInOrderAfterTheInstructions() {
    XCTAssertEqual(
      lines(AppleChatTranscript.entries(instructions: "Be short.", history: kitchenTalk)),
      ["instructions: Be short.", "prompt: Which room is tidy?", "response: The Kitchen."])
    XCTAssertEqual(lines(AppleChatTranscript.entries(instructions: nil, history: [])), [])
  }

  func testTheCountedInputEndsWithTheTurnToAnswer() {
    XCTAssertEqual(
      lines(AppleChatTranscript.entries(instructions: "Be short.", history: kitchenTalk, prompt: "And the Hall?")),
      ["instructions: Be short.", "prompt: Which room is tidy?", "response: The Kitchen.", "prompt: And the Hall?"])
  }

  func testTheSessionStartsWithTheConversation() {
    let session = AppleFoundationModelsSession(instructions: "Be short.", history: kitchenTalk)
    XCTAssertEqual(lines(session.transcript), ["instructions: Be short.", "prompt: Which room is tidy?", "response: The Kitchen."])
  }
}

@available(iOS 26.0, macOS 26.0, *)
final class ModelClassifyTests: XCTestCase {
  func testEachGenerationErrorHasItsCode() {
    typealias Failure = LanguageModelSession.GenerationError
    let context = Failure.Context(debugDescription: "")
    let backend = AppleFoundationModelsBackend()
    let cases: [(Error, AppleAiFailureCode)] = [
      (Failure.guardrailViolation(context), .refusedGuardrail),
      (Failure.refusal(Failure.Refusal(transcriptEntries: []), context), .refusedModel),
      (Failure.exceededContextWindowSize(context), .tooLong),
      (Failure.unsupportedLanguageOrLocale(context), .languageNotSupported),
      (Failure.rateLimited(context), .limitReached),
      (Failure.concurrentRequests(context), .busy),
      (Failure.assetsUnavailable(context), .assetsUnavailable),
      (Failure.unsupportedGuide(context), .schemaRefused),
      (Failure.decodingFailure(context), .invalidOutput),
      (CancellationError(), .cancelled),
      (AppleAiSchemaRefusal(), .schemaRefused),
      (FakeFailure(code: .busy), .error),
    ]
    for (error, code) in cases {
      XCTAssertEqual(backend.classify(error), code, "\(code)")
    }
  }
}
#endif

#if canImport(Translation) && compiler(>=6.2)
import Translation

@available(iOS 26.0, macOS 26.0, *)
final class TranslationClassifyTests: XCTestCase {
  func testEachTranslationErrorHasItsCode() {
    let backend = AppleTranslationBackend()
    let cases: [(Error, AppleAiFailureCode)] = [
      (TranslationError.notInstalled, .languageMissing),
      (TranslationError.alreadyCancelled, .cancelled),
      (TranslationError.unsupportedSourceLanguage, .languageNotSupported),
      (TranslationError.unsupportedTargetLanguage, .languageNotSupported),
      (TranslationError.unsupportedLanguagePairing, .languageNotSupported),
      (TranslationError.nothingToTranslate, .error),
      (CancellationError(), .cancelled),
      (FakeFailure(code: .busy), .error),
    ]
    for (error, code) in cases {
      XCTAssertEqual(backend.classify(error), code, "\(code)")
    }
  }
}
#endif
