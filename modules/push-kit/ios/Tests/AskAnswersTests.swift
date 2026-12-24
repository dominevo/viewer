import XCTest

@testable import PushKitCore

/// `content/<dlv>/answers` (planning#1504): the requests, what each answer of the hub means for an answer the phone holds,
/// and the unsent queue (one file per answer, bounded in count and in age).
final class AskAnswersTests: XCTestCase {
  private let ref = "dlv_AbCdEfGhIjKlMnOpQrStUv"
  private let other = "dlv_ZZZZZZZZZZZZZZZZZZZZZZ"
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "DEVICE-TOKEN", expiresAt: nil)
  private var directory: URL!

  override func setUpWithError() throws {
    directory = FileManager.default.temporaryDirectory.appendingPathComponent("ask-\(UUID().uuidString)", isDirectory: true)
  }

  override func tearDownWithError() throws { try? FileManager.default.removeItem(at: directory) }

  private func json(_ text: String) -> Data { Data(text.utf8) }
  private func response(_ status: Int?, _ body: String = "") -> LiveGrant.Response { LiveGrant.Response(status: status, body: json(body)) }
  private func answer(_ step: String, _ choice: String = "a", at: Int64 = 1_798_100_000_000) -> AskAnswer {
    AskAnswer(step: step, choice: choice, at: at)
  }

  // MARK: requests

  func testTheDeliveryIsReadFromTheContentReferenceOnly() {
    XCTAssertEqual(AskAnswersClient.delivery(ofContentPath: "content/\(ref)"), ref)
    XCTAssertNil(AskAnswersClient.delivery(ofContentPath: "review/\(ref)"))
    XCTAssertNil(AskAnswersClient.delivery(ofContentPath: "content/\(ref)/answers"))
    XCTAssertNil(AskAnswersClient.delivery(ofContentPath: "content/nope"))
  }

  func testTheStateIsAGetWithTheDeviceCredentialInTheHeaderOnly() throws {
    let request = try XCTUnwrap(AskAnswersClient.stateRequest(delivery: ref, credentials: credentials))
    XCTAssertEqual(request.httpMethod, "GET")
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example.com/addon/pipeline-analytics/content/\(ref)/answers")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
    XCTAssertNil(request.httpBody)
    XCTAssertNil(AskAnswersClient.stateRequest(delivery: "nope", credentials: credentials))
    let clear = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T", expiresAt: nil)
    XCTAssertNil(AskAnswersClient.stateRequest(delivery: ref, credentials: clear), "never over clear text")
  }

  func testThePostCarriesTheAnswersAsTheContractWritesThem() throws {
    let request = try XCTUnwrap(
      AskAnswersClient.postRequest(delivery: ref, answers: [answer("w:haus", "a")], credentials: credentials))
    XCTAssertEqual(request.httpMethod, "POST")
    XCTAssertEqual(request.url?.absoluteString, "https://hub.example.com/addon/pipeline-analytics/content/\(ref)/answers")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "application/json")
    XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
    let body = try XCTUnwrap(request.httpBody)
    jsonEqual(
      try JSONSerialization.jsonObject(with: body),
      ["answers": [["step": "w:haus", "choice": "a", "at": 1_798_100_000_000]]] as [String: Any])
  }

  func testAPostIsOneToTenAnswersAndWithinTheBodyCap() {
    XCTAssertNil(AskAnswersClient.postRequest(delivery: ref, answers: [], credentials: credentials))
    let eleven = (0..<11).map { answer("s\($0)") }
    XCTAssertNil(AskAnswersClient.postRequest(delivery: ref, answers: eleven, credentials: credentials))
    let widest = (0..<10).map { answer(String(repeating: "s", count: 63) + "\($0)", String(repeating: "c", count: 16)) }
    let body = AskAnswersClient.postRequest(delivery: ref, answers: widest, credentials: credentials)?.httpBody
    XCTAssertLessThanOrEqual(body?.count ?? .max, AskAnswersClient.maxPostBytes, "ten of the widest answers fit the hub's 4 KB")
  }

  // MARK: the POST answer

  func testThePerAnswerResultsAreRead() {
    let outcome = AskAnswersClient.postOutcome(
      for: response(
        200,
        #"{"results":[{"step":"w:haus","status":"saved","choice":"a"},{"step":"p:warten-auf","status":"already","choice":"c"},{"step":"x","status":"refused","reason":"unknown-step"}]}"#
      ))
    XCTAssertEqual(
      outcome,
      .results([
        AskAnswerResult(step: "w:haus", status: .saved), AskAnswerResult(step: "p:warten-auf", status: .already(choice: "c")),
        AskAnswerResult(step: "x", status: .refused),
      ]))
  }

  func testAnEntryThisBuildCannotReadIsLeftOutAndTheOthersStand() {
    let outcome = AskAnswersClient.postOutcome(
      for: response(200, #"{"results":[{"step":"a","status":"later"},{"status":"saved"},7,{"step":"b","status":"already"}]}"#))
    XCTAssertEqual(outcome, .results([AskAnswerResult(step: "b", status: .already(choice: nil))]))
  }

  func testA200ThatIsNotAResultListKeepsTheAnswers() {
    XCTAssertEqual(AskAnswersClient.postOutcome(for: response(200, "<html>")), .kept("bad-body"))
    XCTAssertEqual(AskAnswersClient.postOutcome(for: response(200, #"{"ok":true}"#)), .kept("bad-body"))
  }

  func testWhatIsDroppedAndWhatIsKeptByStatus() {
    for status in [410, 400, 413] {
      XCTAssertEqual(AskAnswersClient.postOutcome(for: response(status, #"{"reason":"malformed"}"#)), .dropped("http-\(status)"))
    }
    for status in [503, 429, 500, 502, 403] {
      XCTAssertEqual(AskAnswersClient.postOutcome(for: response(status)), .kept("http-\(status)"))
    }
    XCTAssertEqual(AskAnswersClient.postOutcome(for: response(401)), .kept("unauthorized"))
    XCTAssertEqual(AskAnswersClient.postOutcome(for: response(nil)), .kept("network"))
  }

  func testOnlyTheRoutesOwn404EndsAnAnswer() {
    XCTAssertEqual(AskAnswersClient.postOutcome(for: response(404, #"{"reason":"expired"}"#)), .dropped("expired"))
    XCTAssertEqual(AskAnswersClient.postOutcome(for: response(404, #"{"reason":"unknown"}"#)), .dropped("unknown"))
    for body in ["", "<html>Not Found</html>", #"{"reason":"unavailable"}"#, #"{"reason":7}"#, #"{"message":"Not Found"}"#, #"["expired"]"#] {
      XCTAssertEqual(AskAnswersClient.postOutcome(for: response(404, body)), .kept("http-404"), body)
    }
  }

  // MARK: the state

  func testTheStateIsReadAndAnEntryItCannotReadIsLeftOut() {
    let state = AskAnswersClient.stateOutcome(
      for: response(200, #"{"v":1,"answers":[{"step":"w:haus","choice":"a","at":1798100000000},{"step":7,"choice":"a","at":1},{"step":"x"}]}"#))
    XCTAssertEqual(state, [answer("w:haus", "a")])
    XCTAssertEqual(AskAnswersClient.stateOutcome(for: response(200, #"{"v":1,"answers":[]}"#)), [])
  }

  func testAStateThatCannotBeReadIsNoneSoTheBlockStartsFresh() {
    XCTAssertNil(AskAnswersClient.stateOutcome(for: response(200, #"{"v":2,"answers":[]}"#)), "a newer state is not guessed at")
    XCTAssertNil(AskAnswersClient.stateOutcome(for: response(200, "nope")))
    XCTAssertNil(AskAnswersClient.stateOutcome(for: response(404)))
    XCTAssertNil(AskAnswersClient.stateOutcome(for: response(503)))
    XCTAssertNil(AskAnswersClient.stateOutcome(for: response(nil)))
    XCTAssertNil(AskAnswersClient.stateOutcome(for: LiveGrant.Response(status: 200, body: Data(), overCap: true)))
  }

  // MARK: the queue

  private func queue(maxCount: Int = AskAnswerQueue.maxCount) -> AskAnswerQueue { AskAnswerQueue(directory: directory, maxCount: maxCount) }
  private let t0 = Date(timeIntervalSince1970: 1_798_100_000)

  func testEveryAnswerIsItsOwnFile() throws {
    let queue = queue()
    XCTAssertTrue(queue.enqueue(slot: "legacy", delivery: ref, answer: answer("w:haus", "a"), now: t0))
    XCTAssertTrue(queue.enqueue(slot: "legacy", delivery: ref, answer: answer("p:warten-auf", "c"), now: t0.addingTimeInterval(1)))
    XCTAssertTrue(queue.enqueue(slot: "0123456789abcdef", delivery: other, answer: answer("w:haus", "b"), now: t0.addingTimeInterval(2)))
    let files = try FileManager.default.contentsOfDirectory(atPath: directory.path)
    XCTAssertEqual(files.count, 3)
    XCTAssertTrue(files.allSatisfy { $0.hasSuffix(".json") })
    XCTAssertFalse(files.contains { $0.contains("haus") || $0.contains(":") }, "a step id is never a file name")
    let entries = queue.entries(now: t0.addingTimeInterval(3))
    XCTAssertEqual(entries.map(\.answer.step), ["w:haus", "p:warten-auf", "w:haus"], "oldest first")
    XCTAssertEqual(entries.map(\.slot), ["legacy", "legacy", "0123456789abcdef"])
    XCTAssertEqual(queue.answers(slot: "legacy", delivery: ref, now: t0), [answer("w:haus", "a"), answer("p:warten-auf", "c")])
    XCTAssertEqual(queue.answers(slot: "legacy", delivery: other, now: t0), [])
  }

  func testAFileHoldsNoHostAndNoCredential() throws {
    XCTAssertTrue(queue().enqueue(slot: "legacy", delivery: ref, answer: answer("w:haus"), now: t0))
    let name = try XCTUnwrap(try FileManager.default.contentsOfDirectory(atPath: directory.path).first)
    let object = try XCTUnwrap(
      try JSONSerialization.jsonObject(with: Data(contentsOf: directory.appendingPathComponent(name))) as? [String: Any])
    XCTAssertEqual(Set(object.keys), ["v", "slot", "dlv", "step", "choice", "at", "queued"])
  }

  func testTheFirstAnswerOfAStepStandsInTheQueueToo() {
    let queue = queue()
    XCTAssertTrue(queue.enqueue(slot: "legacy", delivery: ref, answer: answer("w:haus", "a"), now: t0))
    XCTAssertTrue(queue.enqueue(slot: "legacy", delivery: ref, answer: answer("w:haus", "b"), now: t0), "held already: not an error")
    XCTAssertEqual(queue.answers(slot: "legacy", delivery: ref, now: t0), [answer("w:haus", "a")])
  }

  func testWhatCannotBeAnAnswerIsNotQueued() {
    let queue = queue()
    XCTAssertFalse(queue.enqueue(slot: "legacy", delivery: "nope", answer: answer("s"), now: t0))
    XCTAssertFalse(queue.enqueue(slot: "../x", delivery: ref, answer: answer("s"), now: t0))
    XCTAssertFalse(queue.enqueue(slot: "legacy", delivery: ref, answer: answer(""), now: t0))
    XCTAssertFalse(queue.enqueue(slot: "legacy", delivery: ref, answer: answer(String(repeating: "s", count: 65)), now: t0))
    XCTAssertFalse(queue.enqueue(slot: "legacy", delivery: ref, answer: answer("s", String(repeating: "c", count: 17)), now: t0))
    XCTAssertEqual(queue.entries(now: t0), [])
  }

  func testAnAnswerOlderThanADayIsDropped() throws {
    let queue = queue()
    queue.enqueue(slot: "legacy", delivery: ref, answer: answer("old"), now: t0)
    queue.enqueue(slot: "legacy", delivery: ref, answer: answer("new"), now: t0.addingTimeInterval(3600))
    XCTAssertEqual(queue.entries(now: t0.addingTimeInterval(AskAnswerQueue.maxAge)).map(\.answer.step), ["old", "new"])
    XCTAssertEqual(queue.entries(now: t0.addingTimeInterval(AskAnswerQueue.maxAge + 1)).map(\.answer.step), ["new"])
    XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: directory.path).count, 1, "the file is gone, not skipped")
  }

  func testTheQueueKeepsTheNewestWhenItIsFull() throws {
    let queue = queue(maxCount: 3)
    for index in 0..<5 {
      queue.enqueue(slot: "legacy", delivery: ref, answer: answer("s\(index)"), now: t0.addingTimeInterval(Double(index)))
    }
    XCTAssertEqual(queue.entries(now: t0.addingTimeInterval(10)).map(\.answer.step), ["s2", "s3", "s4"])
    XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: directory.path).count, 3)
  }

  func testEveryAnswerGivenUpOnIsLoggedByCountAndReasonNeverByContent() throws {
    var lines: [(String, [String: Any])] = []
    let queue = AskAnswerQueue(directory: directory, maxCount: 2, log: { lines.append(($0, $1)) })
    func dropped(_ reason: String) -> [Int] {
      lines.filter { $0.0 == "ask answers dropped unsent" && $0.1["reason"] as? String == reason }.compactMap { $0.1["count"] as? Int }
    }
    queue.enqueue(slot: "legacy", delivery: ref, answer: answer("old-one"), now: t0)
    queue.enqueue(slot: "legacy", delivery: ref, answer: answer("old-two"), now: t0.addingTimeInterval(1))
    XCTAssertTrue(lines.isEmpty, "nothing dropped, nothing said")
    let later = t0.addingTimeInterval(AskAnswerQueue.maxAge + 60)
    _ = queue.entries(now: later)
    XCTAssertEqual(dropped("expired"), [2])
    try Data("{}".utf8).write(to: directory.appendingPathComponent("legacy.\(ref).0000000000000000.json"))
    _ = queue.entries(now: later)
    XCTAssertEqual(dropped("unreadable"), [1])
    for index in 0..<3 { queue.enqueue(slot: "legacy", delivery: ref, answer: answer("new-\(index)"), now: later.addingTimeInterval(Double(index))) }
    XCTAssertEqual(dropped("over-cap"), [1])
    for line in lines {
      XCTAssertEqual(Set(line.1.keys), ["reason", "count"])
      XCTAssertFalse("\(line.1)".contains("old") || "\(line.1)".contains("new"))
    }
  }

  func testAFileThatIsNotAnAnswerIsRemovedAndAStrangerIsLeftAlone() throws {
    let queue = queue()
    queue.enqueue(slot: "legacy", delivery: ref, answer: answer("s"), now: t0)
    try Data("{}".utf8).write(to: directory.appendingPathComponent("legacy.\(ref).0000000000000000.json"))
    try Data("note".utf8).write(to: directory.appendingPathComponent("readme.txt"))
    XCTAssertEqual(queue.entries(now: t0).map(\.answer.step), ["s"])
    XCTAssertEqual(Set(try FileManager.default.contentsOfDirectory(atPath: directory.path)).count, 2)
    XCTAssertTrue(FileManager.default.fileExists(atPath: directory.appendingPathComponent("readme.txt").path))
  }

  func testRemovingAnEntryRemovesItsFileOnly() {
    let queue = queue()
    queue.enqueue(slot: "legacy", delivery: ref, answer: answer("a"), now: t0)
    queue.enqueue(slot: "legacy", delivery: ref, answer: answer("b"), now: t0)
    let first = queue.entries(now: t0).first { $0.answer.step == "a" }
    first.map(queue.remove)
    XCTAssertEqual(queue.entries(now: t0).map(\.answer.step), ["b"])
  }

  func testAnEmptyOrMissingFolderIsAnEmptyQueue() {
    XCTAssertEqual(queue().entries(now: t0), [])
  }
}
