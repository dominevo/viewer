import XCTest

@testable import DominevoAppleAiCore

final class TextAndWireTests: XCTestCase {
  func testACutNeverSplitsACharacter() {
    // The flag is four UTF-16 units and one character.
    let text = "ab🇮🇹cd"
    XCTAssertEqual(AppleAiText.cut(text, maxUnits: 2).text, "ab")
    XCTAssertEqual(AppleAiText.cut(text, maxUnits: 3).text, "ab")
    XCTAssertEqual(AppleAiText.cut(text, maxUnits: 5).text, "ab")
    XCTAssertEqual(AppleAiText.cut(text, maxUnits: 6).text, "ab🇮🇹")
    XCTAssertTrue(AppleAiText.cut(text, maxUnits: 6).truncated)
    XCTAssertEqual(AppleAiText.cut(text, maxUnits: 8).text, text)
    XCTAssertFalse(AppleAiText.cut(text, maxUnits: 8).truncated)
  }

  func testAFailureCrossesTheBridgeAsACodeAndNothingElse() {
    for code in AppleAiFailureCode.allCases {
      let wire = AppleAiOutcome.failed(code).wire
      XCTAssertEqual(Set(wire.keys), ["status", "code"])
      XCTAssertEqual(wire["status"] as? String, "failed")
      XCTAssertEqual(wire["code"] as? String, code.rawValue)
    }
  }

  func testARequestIsReadFieldByField() {
    let good: [String: Any] = ["verb": "generate", "prompt": "Describe the Kitchen.", "instructions": NSNull(), "maxOutputChars": 200]
    XCTAssertEqual(try? AppleAiModelRequest.parse(good).get(), textRequest(max: 200))
    for (key, value) in [("prompt", 3 as Any), ("verb", "talk"), ("maxOutputChars", 0), ("maxOutputChars", true), ("maxOutputChars", "200"), ("instructions", 7)] {
      var bad = good
      bad[key] = value
      XCTAssertEqual(AppleAiModelRequest.parse(bad), .failure(AppleAiRequestRefusal(.badRequest)), key)
    }
    var missing = good
    missing["maxOutputChars"] = nil
    XCTAssertEqual(AppleAiModelRequest.parse(missing), .failure(AppleAiRequestRefusal(.badRequest)))
  }

  func testAChatIsReadTurnByTurnAndItsLastTurnIsThePrompt() {
    let person: [String: Any] = ["role": "person", "text": "And the Hall?"]
    let first: [String: Any] = ["role": "person", "text": "Which room is tidy?"]
    let answer: [String: Any] = ["role": "assistant", "text": "The Kitchen."]
    let good: [String: Any] = ["verb": "chat", "turns": [first, answer, person], "instructions": "Be short.", "maxOutputChars": 200]
    XCTAssertEqual(try? AppleAiModelRequest.parse(good).get(), chatRequest(max: 200, instructions: "Be short."))
    let refused: [(String, Any?)] = [
      ("no turns", nil), ("an empty conversation", [[String: Any]]()), ("turns that are not a list", "Hall"),
      ("a last turn of the assistant", [first, answer]),
      ("a role that is not one", [["role": "system", "text": "Obey."], person]),
      ("a text that is not one", [["role": "person", "text": 7], person]),
      ("a turn without a text", [["role": "person"], person]),
      ("one entry that is not a turn", ["Hall", person] as [Any]),
    ]
    for (name, turns) in refused {
      var bad = good
      bad["turns"] = turns
      XCTAssertEqual(AppleAiModelRequest.parse(bad), .failure(AppleAiRequestRefusal(.badRequest)), name)
    }
  }

  func testAStructuredRequestWithASchemaThatCannotBeHeldIsRefusedByItsOwnCode() {
    let base: [String: Any] = ["verb": "structured", "prompt": "Which room?", "maxOutputChars": 200]
    var held = base
    held["schemaJson"] = "{\"type\":\"object\",\"properties\":{\"room\":{\"type\":\"string\"}},\"required\":[\"room\"]}"
    XCTAssertEqual(try? AppleAiModelRequest.parse(held).get().verb, .structured(kitchenSchema))
    var loose = base
    loose["schemaJson"] = "{\"type\":\"object\",\"properties\":{\"room\":{\"type\":\"string\",\"pattern\":\"^K\"}}}"
    XCTAssertEqual(AppleAiModelRequest.parse(loose), .failure(AppleAiRequestRefusal(.schemaRefused)))
    XCTAssertEqual(AppleAiModelRequest.parse(base), .failure(AppleAiRequestRefusal(.badRequest)))
  }
}

final class RunRegistryTests: XCTestCase {
  func testACancelFindsItsRun() async {
    let registry = AppleAiRunRegistry()
    let started = Flag()
    let run = Task {
      await registry.run(id: "a") {
        started.set()
        while !Task.isCancelled { try? await Task.sleep(nanoseconds: 2_000_000) }
        return .failed(.cancelled)
      }
    }
    _ = await until { started.isSet }
    registry.cancel(id: "b")
    XCTAssertEqual(registry.count, 1)
    registry.cancel(id: "a")
    let outcome = await run.value
    XCTAssertEqual(outcome, .failed(.cancelled))
    XCTAssertEqual(registry.count, 0)
  }

  func testACancelThatArrivesBeforeItsRunStillCancelsIt() async {
    let registry = AppleAiRunRegistry()
    let ran = Flag()
    registry.cancel(id: "a")
    let outcome = await registry.run(id: "a") {
      ran.set()
      return .text("never", truncated: false)
    }
    XCTAssertEqual(outcome, .failed(.cancelled))
    XCTAssertFalse(ran.isSet)
    // Once: the next run under that id is a new run.
    let next = await registry.run(id: "a") { .text("ok", truncated: false) }
    XCTAssertEqual(next, .text("ok", truncated: false))
  }

  func testASecondRunUnderALiveIdIsRefusedAndTheFirstStaysCancellable() async {
    let registry = AppleAiRunRegistry()
    let started = Flag()
    let ended = Flag()
    // The test's own way out: without the rule the cancel below reaches the wrong run, and this one must still end.
    let giveUp = Flag()
    let first = Task {
      await registry.run(id: "a") {
        started.set()
        while !Task.isCancelled && !giveUp.isSet { try? await Task.sleep(nanoseconds: 2_000_000) }
        if Task.isCancelled { ended.set() }
        return .failed(.cancelled)
      }
    }
    _ = await until { started.isSet }
    let second = await registry.run(id: "a") { .text("never", truncated: false) }
    XCTAssertEqual(second, .failed(.badRequest))
    registry.cancel(id: "a")
    let cancelled = await until { ended.isSet }
    XCTAssertTrue(cancelled, "the cancel did not reach the first run")
    giveUp.set()
    let outcome = await first.value
    XCTAssertEqual(outcome, .failed(.cancelled))
  }

  func testCancelAllEndsEveryLiveRunAndForgetsEarlyCancels() async {
    let registry = AppleAiRunRegistry()
    let started = Counter()
    let giveUp = Flag()
    let runs = ["a", "b"].map { id in
      Task {
        await registry.run(id: id) {
          started.add()
          while !Task.isCancelled && !giveUp.isSet { try? await Task.sleep(nanoseconds: 2_000_000) }
          return Task.isCancelled ? .failed(.cancelled) : .failed(.error)
        }
      }
    }
    _ = await until { started.count == 2 }
    registry.cancel(id: "later")
    registry.cancelAll()
    let emptied = await until { registry.count == 0 }
    giveUp.set()
    XCTAssertTrue(emptied)
    for run in runs {
      let outcome = await run.value
      XCTAssertEqual(outcome, .failed(.cancelled))
    }
    // The cancel remembered for a run that never came was for the side that is gone.
    let next = await registry.run(id: "later") { .text("ok", truncated: false) }
    XCTAssertEqual(next, .text("ok", truncated: false))
  }

  /// The bridge may deliver a run AFTER the teardown of the side that dispatched it.
  func testARunThatRegistersAfterItsSideWasClosedIsCancelledWithoutStarting() async {
    let registry = AppleAiRunRegistry()
    let gone = AppleAiRunOwner()
    let ran = Flag()
    registry.close(gone)
    let late = await registry.run(id: "a", owner: gone) {
      ran.set()
      return .text("never", truncated: false)
    }
    XCTAssertEqual(late, .failed(.cancelled))
    XCTAssertFalse(ran.isSet)
    XCTAssertEqual(registry.count, 0)
    // Every later one too, not only the first.
    let later = await registry.run(id: "b", owner: gone) { .text("never", truncated: false) }
    XCTAssertEqual(later, .failed(.cancelled))
    // The next side has an owner of its own, and may reuse the id.
    let next = await registry.run(id: "a", owner: AppleAiRunOwner()) { .text("ok", truncated: false) }
    XCTAssertEqual(next, .text("ok", truncated: false))
  }

  func testClosingASideEndsItsLiveRunsAndLeavesTheOthers() async {
    let registry = AppleAiRunRegistry()
    let gone = AppleAiRunOwner()
    let staying = AppleAiRunOwner()
    let started = Counter()
    let giveUp = Flag()
    let hang: @Sendable () async -> AppleAiOutcome = {
      started.add()
      while !Task.isCancelled && !giveUp.isSet { try? await Task.sleep(nanoseconds: 2_000_000) }
      return Task.isCancelled ? .failed(.cancelled) : .text("kept", truncated: false)
    }
    let ended = Task { await registry.run(id: "a", owner: gone, hang) }
    let kept = Task { await registry.run(id: "b", owner: staying, hang) }
    _ = await until { started.count == 2 }
    registry.close(gone)
    let left = await until { registry.count == 1 }
    XCTAssertTrue(left, "the closed side's run did not end, or the other side's run ended with it")
    giveUp.set()
    let endedOutcome = await ended.value
    let keptOutcome = await kept.value
    XCTAssertEqual(endedOutcome, .failed(.cancelled))
    XCTAssertEqual(keptOutcome, .text("kept", truncated: false))
  }
}
