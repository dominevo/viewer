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
    for (key, value) in [("prompt", 3 as Any), ("verb", "chat"), ("maxOutputChars", 0), ("maxOutputChars", true), ("maxOutputChars", "200"), ("instructions", 7)] {
      var bad = good
      bad[key] = value
      XCTAssertEqual(AppleAiModelRequest.parse(bad), .failure(AppleAiRequestRefusal(.badRequest)), key)
    }
    var missing = good
    missing["maxOutputChars"] = nil
    XCTAssertEqual(AppleAiModelRequest.parse(missing), .failure(AppleAiRequestRefusal(.badRequest)))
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
    let first = Task {
      await registry.run(id: "a") {
        started.set()
        while !Task.isCancelled { try? await Task.sleep(nanoseconds: 2_000_000) }
        return .failed(.cancelled)
      }
    }
    _ = await until { started.isSet }
    let second = await registry.run(id: "a") { .text("never", truncated: false) }
    XCTAssertEqual(second, .failed(.badRequest))
    registry.cancel(id: "a")
    let outcome = await first.value
    XCTAssertEqual(outcome, .failed(.cancelled))
  }
}
