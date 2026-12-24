import XCTest

@testable import DominevoAppleAiCore

final class ModelRunnerTests: XCTestCase {
  func testAnAnswerIsTheLastSnapshot() async {
    let backend = FakeModelBackend(.snapshots(["The", "The Kitchen", "The Kitchen is tidy."]))
    let outcome = await AppleAiModelRunner(backend: backend).run(textRequest()) { _ in }
    XCTAssertEqual(outcome, .text("The Kitchen is tidy.", truncated: false))
  }

  func testEveryRunOpensItsOwnSessionWithItsOwnInstructions() async {
    let backend = FakeModelBackend(.snapshots(["one"]), .snapshots(["two"]))
    let runner = AppleAiModelRunner(backend: backend)
    _ = await runner.run(textRequest(instructions: "Answer as Alice.")) { _ in }
    _ = await runner.run(textRequest(instructions: nil)) { _ in }
    XCTAssertEqual(backend.sessions.count, 2)
    XCTAssertFalse(backend.sessions[0] === backend.sessions[1])
    XCTAssertEqual(backend.sessions.map(\.asked.count), [1, 1])
    XCTAssertEqual(backend.sessions.map(\.instructions), ["Answer as Alice.", nil])
  }

  func testGenerateDeliversNoPiecesAndStreamDeliversEachOne() async {
    let pieces = Texts()
    let backend = FakeModelBackend(.snapshots(["a", "ab"]), .snapshots(["a", "ab"]))
    let runner = AppleAiModelRunner(backend: backend)
    _ = await runner.run(textRequest(.generate)) { pieces.add($0) }
    XCTAssertEqual(pieces.all, [])
    _ = await runner.run(textRequest(.stream)) { pieces.add($0) }
    XCTAssertEqual(pieces.all, ["a", "ab"])
  }

  func testTheAnswerIsCutAtTheOutputLimitAndSaysSo() async {
    let pieces = Texts()
    let backend = FakeModelBackend(.snapshots(["Meet", "Meeting at", "Meeting at nine", "Meeting at nine in the Kitchen"]))
    let outcome = await AppleAiModelRunner(backend: backend).run(textRequest(.stream, max: 12)) { pieces.add($0) }
    XCTAssertEqual(outcome, .text("Meeting at n", truncated: true))
    // The model was told to stop at the first snapshot over the limit, and no piece is longer than the limit.
    XCTAssertTrue(backend.sessions[0].stopped.isSet)
    XCTAssertEqual(pieces.all, ["Meet", "Meeting at", "Meeting at n"])
  }

  func testAnAnswerExactlyAtTheLimitIsNotTruncated() async {
    let backend = FakeModelBackend(.snapshots(["Meeting"]))
    let outcome = await AppleAiModelRunner(backend: backend).run(textRequest(max: 7)) { _ in }
    XCTAssertEqual(outcome, .text("Meeting", truncated: false))
  }

  /// The cap counts UTF-16 units and cuts on a whole character: an emoji (two units) is kept or left out.
  func testACapInsideAnEmojiLeavesTheEmojiOutAndSaysTruncated() async {
    let smiles = String(repeating: "\u{1F600}", count: 30)
    let backend = FakeModelBackend(.snapshots([String(smiles.prefix(11)), smiles]))
    let outcome = await AppleAiModelRunner(backend: backend).run(textRequest(max: 41)) { _ in }
    XCTAssertEqual(outcome, .text(String(repeating: "\u{1F600}", count: 20), truncated: true))
    XCTAssertTrue(backend.sessions[0].stopped.isSet)
  }

  /// The only stop that is not the cap is the context window, and it is never silent.
  func testATextTheContextWindowStoppedIsWhatWasWrittenMarkedTruncated() async {
    let backend = FakeModelBackend(.snapshotsThenThrow(["Meet", "Meeting at"], FakeFailure(code: .tooLong)))
    let outcome = await AppleAiModelRunner(backend: backend).run(textRequest(max: 1000)) { _ in }
    XCTAssertEqual(outcome, .text("Meeting at", truncated: true))
  }

  func testAnInputThatDoesNotFitIsTooLongAndADocumentTheWindowCutIsInvalid() async {
    let nothing = FakeModelBackend(.snapshotsThenThrow([], FakeFailure(code: .tooLong)))
    let unread = await AppleAiModelRunner(backend: nothing).run(textRequest()) { _ in }
    XCTAssertEqual(unread, .failed(.tooLong))
    let half = FakeModelBackend(.snapshotsThenThrow(["{\"room\":"], FakeFailure(code: .tooLong)))
    let cut = await AppleAiModelRunner(backend: half).run(textRequest(.structured(kitchenSchema))) { _ in }
    XCTAssertEqual(cut, .failed(.invalidOutput))
    let none = FakeModelBackend(.snapshotsThenThrow([], FakeFailure(code: .tooLong)))
    let refusedInput = await AppleAiModelRunner(backend: none).run(textRequest(.structured(kitchenSchema))) { _ in }
    XCTAssertEqual(refusedInput, .failed(.tooLong))
  }

  /// A failure that is not the context window keeps its own code, also after text was written.
  func testAGuardrailAfterSomeTextIsARefusalNotAShortAnswer() async {
    let backend = FakeModelBackend(.snapshotsThenThrow(["Meet"], FakeFailure(code: .refusedGuardrail)))
    let outcome = await AppleAiModelRunner(backend: backend).run(textRequest()) { _ in }
    XCTAssertEqual(outcome, .failed(.refusedGuardrail))
  }

  func testACancelDuringAGenerateStopsTheModelAndAnswersCancelledOnce() async {
    let backend = FakeModelBackend(.hangAfter("The"))
    let runner = AppleAiModelRunner(backend: backend)
    let answers = Counter()
    let task = Task { () -> AppleAiOutcome in
      let outcome = await runner.run(textRequest(.generate)) { _ in }
      answers.add()
      return outcome
    }
    let started = await until { backend.sessions.first?.started.isSet == true }
    XCTAssertTrue(started)
    task.cancel()
    let outcome = await task.value
    XCTAssertEqual(outcome, .failed(.cancelled))
    XCTAssertTrue(backend.sessions[0].stopped.isSet)
    XCTAssertEqual(answers.count, 1)
  }

  func testACancelledStructuredRunAnswersCancelled() async {
    let backend = FakeModelBackend(.hangAfter(""))
    let runner = AppleAiModelRunner(backend: backend)
    let task = Task { await runner.run(textRequest(.structured(kitchenSchema))) { _ in } }
    _ = await until { backend.sessions.first?.started.isSet == true }
    task.cancel()
    let outcome = await task.value
    XCTAssertEqual(outcome, .failed(.cancelled))
  }

  func testACancelTheSessionSwallowedIsStillCancelledNeverAHalfAnswer() async {
    for verb in [AppleAiModelVerb.generate, .structured(kitchenSchema)] {
      let backend = FakeModelBackend(.endsQuietlyOnCancel("{}"))
      let runner = AppleAiModelRunner(backend: backend)
      let task = Task { await runner.run(textRequest(verb)) { _ in } }
      _ = await until { backend.sessions.first?.started.isSet == true }
      task.cancel()
      let outcome = await task.value
      XCTAssertEqual(outcome, .failed(.cancelled))
    }
  }

  func testAStructuredAnswerPastAStringBoundIsInvalidNeverHandedOver() async {
    let bounded = AppleAiSchema.object(description: nil, properties: [
      AppleAiSchemaProperty(name: "room", schema: .string(description: nil, constant: nil, maxLength: 4), isOptional: false)
    ])
    let long = FakeModelBackend(.structured([.init(json: "{\"room\":\"Kitchen\"}", isComplete: true)]))
    let refused = await AppleAiModelRunner(backend: long).run(textRequest(.structured(bounded))) { _ in }
    XCTAssertEqual(refused, .failed(.invalidOutput))
    let short = FakeModelBackend(.structured([.init(json: "{\"room\":\"Hall\"}", isComplete: true)]))
    let kept = await AppleAiModelRunner(backend: short).run(textRequest(.structured(bounded))) { _ in }
    XCTAssertEqual(kept, .json("{\"room\":\"Hall\"}"))
  }

  func testASecondRunIsBusyUntilTheFirstHasReallyEnded() async {
    let backend = FakeModelBackend(.hangAfter("The"), .snapshots(["free"]))
    let runner = AppleAiModelRunner(backend: backend)
    let first = Task { await runner.run(textRequest()) { _ in } }
    _ = await until { backend.sessions.first?.started.isSet == true }
    let second = await runner.run(textRequest()) { _ in }
    XCTAssertEqual(second, .failed(.busy))
    XCTAssertEqual(backend.sessions.count, 1)
    first.cancel()
    _ = await first.value
    let third = await runner.run(textRequest()) { _ in }
    XCTAssertEqual(third, .text("free", truncated: false))
  }

  func testAFailureCarriesTheBackendsCodeAndFreesTheEngine() async {
    // `.tooLong` after some text is the context window ending the answer: its own tests, above.
    for code in [AppleAiFailureCode.refusedGuardrail, .refusedModel, .languageNotSupported, .limitReached, .assetsUnavailable, .error] {
      let backend = FakeModelBackend(.snapshotsThenThrow(["The Kitch"], FakeFailure(code: code)), .snapshots(["again"]))
      let runner = AppleAiModelRunner(backend: backend)
      let outcome = await runner.run(textRequest()) { _ in }
      // The part written before the failure is not handed out as an answer.
      XCTAssertEqual(outcome, .failed(code))
      let next = await runner.run(textRequest()) { _ in }
      XCTAssertEqual(next, .text("again", truncated: false))
    }
  }

  func testARefusalLeavesTheStatusAsItWas() async {
    let backend = FakeModelBackend(.snapshotsThenThrow([], FakeFailure(code: .refusedGuardrail)))
    let runner = AppleAiModelRunner(backend: backend)
    let before = runner.status
    _ = await runner.run(textRequest()) { _ in }
    XCTAssertEqual(runner.status, before)
    XCTAssertEqual(runner.status, .available(contextTokens: 4096, languages: ["de", "it"]))
  }

  func testAModelThatIsNotAvailableIsNeverAsked() async {
    let cases: [(AppleAiModelAvailability, AppleAiFailureCode)] = [
      (.notEligible, .deviceNotEligible), (.settingOff, .settingOff), (.preparing, .preparing), (.unsupportedOS, .notSupported), (.unknown, .error),
    ]
    for (state, code) in cases {
      let backend = FakeModelBackend(.snapshots(["never"]))
      backend.state = state
      let outcome = await AppleAiModelRunner(backend: backend).run(textRequest()) { _ in }
      XCTAssertEqual(outcome, .failed(code))
      XCTAssertEqual(backend.sessions.count, 0)
    }
  }

  func testAnInputThatFillsTheCountedContextIsTooLongBeforeTheModelIsAsked() async {
    let backend = FakeModelBackend(.snapshots(["never"]))
    backend.tokens = 4096
    let outcome = await AppleAiModelRunner(backend: backend).run(textRequest()) { _ in }
    XCTAssertEqual(outcome, .failed(.tooLong))
    XCTAssertEqual(backend.sessions.count, 0)
    backend.tokens = 4095
    let fits = await AppleAiModelRunner(backend: backend).run(textRequest()) { _ in }
    XCTAssertEqual(fits, .text("never", truncated: false))
  }

  func testAChatOpensASessionWithWhatWasSaidAsksTheLastTurnAndStreams() async {
    let pieces = Texts()
    let backend = FakeModelBackend(.snapshots(["The", "The Hall too."]), .snapshots(["one"]))
    let runner = AppleAiModelRunner(backend: backend)
    let outcome = await runner.run(chatRequest(instructions: "Be short.")) { pieces.add($0) }
    XCTAssertEqual(outcome, .text("The Hall too.", truncated: false))
    XCTAssertEqual(pieces.all, ["The", "The Hall too."])
    XCTAssertEqual(backend.sessions[0].instructions, "Be short.")
    XCTAssertEqual(backend.sessions[0].history, kitchenTalk)
    XCTAssertEqual(backend.sessions[0].prompt, "And the Hall?")
    // The next run has a session of its own, with nothing of this conversation.
    _ = await runner.run(textRequest()) { _ in }
    XCTAssertEqual(backend.sessions.count, 2)
    XCTAssertEqual(backend.sessions[1].history, [])
  }

  func testTheWholeConversationIsCountedNotOnlyItsLastTurn() async {
    let backend = FakeModelBackend(.snapshots(["ok"]))
    // Each part counts on its own: leaving any of them out would fit.
    backend.count = { instructions, history, prompt in (instructions == nil ? 0 : 1000) + history.count * 1000 + (prompt.isEmpty ? 0 : 1096) }
    let runner = AppleAiModelRunner(backend: backend)
    let full = await runner.run(chatRequest(instructions: "Be short.")) { _ in }
    XCTAssertEqual(full, .failed(.tooLong))
    XCTAssertTrue(backend.sessions.isEmpty)
    let fits = await runner.run(chatRequest()) { _ in }
    XCTAssertEqual(fits, .text("ok", truncated: false))
  }

  func testAChatKeepsARefusalAndAFullContextApart() async {
    for code in [AppleAiFailureCode.refusedGuardrail, .refusedModel, .tooLong] {
      let backend = FakeModelBackend(.snapshotsThenThrow([], FakeFailure(code: code)))
      let outcome = await AppleAiModelRunner(backend: backend).run(chatRequest()) { _ in }
      XCTAssertEqual(outcome, .failed(code))
    }
    let filled = FakeModelBackend(.snapshotsThenThrow(["The Hall"], FakeFailure(code: .tooLong)))
    let cut = await AppleAiModelRunner(backend: filled).run(chatRequest()) { _ in }
    XCTAssertEqual(cut, .text("The Hall", truncated: true))
  }

  func testAStructuredAnswerIsTheCompleteDocument() async {
    let backend = FakeModelBackend(.structured([.init(json: "{\"room\":", isComplete: false), .init(json: "{\"room\":\"Kitchen\"}", isComplete: true)]))
    let outcome = await AppleAiModelRunner(backend: backend).run(textRequest(.structured(kitchenSchema))) { _ in }
    XCTAssertEqual(outcome, .json("{\"room\":\"Kitchen\"}"))
    XCTAssertEqual(backend.sessions[0].schema, kitchenSchema)
  }

  func testAStructuredAnswerThatEndsIncompleteIsNotAnAnswer() async {
    let backend = FakeModelBackend(.structured([.init(json: "{\"room\":\"Kit", isComplete: false)]))
    let outcome = await AppleAiModelRunner(backend: backend).run(textRequest(.structured(kitchenSchema))) { _ in }
    XCTAssertEqual(outcome, .failed(.invalidOutput))
  }

  func testAStructuredAnswerOverTheOutputLimitIsStoppedAndRefused() async {
    let backend = FakeModelBackend(.structured([.init(json: "{\"room\":\"Kitchen\"}", isComplete: true), .init(json: "never", isComplete: true)]))
    let outcome = await AppleAiModelRunner(backend: backend).run(textRequest(.structured(kitchenSchema), max: 10)) { _ in }
    XCTAssertEqual(outcome, .failed(.invalidOutput))
    XCTAssertTrue(backend.sessions[0].stopped.isSet)
  }

  func testLimitsFollowTheContextTheModelReports() {
    XCTAssertEqual(AppleAiLimits.forContext(tokens: 4096), AppleAiLimits(contextTokens: 4096, maxInputChars: 6144, maxOutputChars: 6144))
    XCTAssertEqual(AppleAiLimits.forContext(tokens: 8192).maxInputChars, 12288)
    let wire = AppleAiModelAvailability.available(contextTokens: 8192, languages: ["it", "de", "it"]).wire
    XCTAssertEqual(wire["contextTokens"] as? Int, 8192)
    XCTAssertEqual(wire["maxInputChars"] as? Int, 12288)
    XCTAssertEqual(wire["languages"] as? [String], ["de", "it"])
  }

  func testEachUnavailableStateHasItsOwnWord() {
    let words = [AppleAiModelAvailability.notEligible, .settingOff, .preparing, .unsupportedOS, .unknown].map { $0.wire["state"] as? String }
    XCTAssertEqual(words, ["not-eligible", "setting-off", "preparing", "unsupported-os", "unknown"])
  }
}
