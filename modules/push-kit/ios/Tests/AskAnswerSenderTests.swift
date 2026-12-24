import XCTest

@testable import PushKitCore

/// The pass that empties the queue of unsent answers (planning#1504): every answer to the hub of the slot that received
/// its notification, under that slot's credential; ten at most in a POST; one pass at a time.
final class AskAnswerSenderTests: XCTestCase {
  private let first = "dlv_AAAAAAAAAAAAAAAAAAAAAA"
  private let second = "dlv_BBBBBBBBBBBBBBBBBBBBBB"
  private let slotA = "aaaaaaaaaaaaaaaa"
  private let slotB = "bbbbbbbbbbbbbbbb"
  private let time = Date(timeIntervalSince1970: 1_798_100_000)
  private var directory: URL!

  override func setUpWithError() throws {
    directory = FileManager.default.temporaryDirectory.appendingPathComponent("ask-sender-\(UUID().uuidString)", isDirectory: true)
  }

  override func tearDownWithError() throws { try? FileManager.default.removeItem(at: directory) }

  private final class Transport: CameraControls.Transport {
    var requests: [URLRequest] = []
    var pending: [(LiveGrant.Response) -> Void] = []
    func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
      requests.append(request)
      pending.append(completion)
    }
    func send(_ request: URLRequest, maxBodyBytes: Int, completion: @escaping (LiveGrant.Response) -> Void) {
      send(request, completion: completion)
    }
    func answer(_ index: Int, _ status: Int?, _ body: String = "") {
      pending[index](LiveGrant.Response(status: status, body: Data(body.utf8)))
    }
    func steps(_ index: Int) -> [String] {
      guard let body = requests[index].httpBody, let root = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
      else { return [] }
      return (root["answers"] as? [[String: Any]] ?? []).compactMap { $0["step"] as? String }
    }
    /// The hub's answer that takes every answer of the request.
    func save(_ index: Int) {
      let results = steps(index).map { #"{"step":"\#($0)","status":"saved"}"# }.joined(separator: ",")
      answer(index, 200, #"{"results":[\#(results)]}"#)
    }
    func delivery(_ index: Int) -> String { requests[index].url?.pathComponents.dropLast().last ?? "" }
    func authorization(_ index: Int) -> String? { requests[index].value(forHTTPHeaderField: "Authorization") }
  }

  private var lines: [(String, [String: Any])] = []

  /// A sender whose slots each have their own hub and credential; `without` names slots that hold none.
  private func make(without: Set<String> = []) -> (AskAnswerSender, Transport, AskAnswerQueue) {
    let transport = Transport()
    let queue = AskAnswerQueue(directory: directory)
    let sender = AskAnswerSender(
      queue: queue, transport: transport,
      credentials: { slot in
        without.contains(slot) ? nil : ApiCredentials(endpoint: URL(string: "https://\(slot).example.net")!, token: "TOKEN-\(slot)", expiresAt: nil)
      },
      log: { [weak self] in self?.lines.append(($0, $1)) }, now: { [time] in time }, io: { $0() })
    return (sender, transport, queue)
  }

  private func hold(_ queue: AskAnswerQueue, _ slot: String, _ delivery: String, _ step: String, at offset: TimeInterval = 0) {
    XCTAssertTrue(
      queue.enqueue(slot: slot, delivery: delivery, answer: AskAnswer(step: step, choice: "a", at: 1), now: time.addingTimeInterval(offset)))
  }

  func testEachSlotsAnswersGoToItsOwnHubWithItsOwnCredential() {
    let (sender, transport, queue) = make()
    hold(queue, slotA, first, "one")
    hold(queue, slotB, second, "two")
    var reports: [AskAnswerSender.Report]?
    sender.flush { reports = $0 }
    XCTAssertEqual(transport.requests.count, 1, "one request at a time")
    transport.save(0)
    XCTAssertEqual(transport.requests.count, 2)
    transport.save(1)
    XCTAssertEqual(transport.requests.map { $0.url?.host }, ["\(slotA).example.net", "\(slotB).example.net"])
    XCTAssertEqual((0..<2).map(transport.authorization), ["Bearer TOKEN-\(slotA)", "Bearer TOKEN-\(slotB)"])
    XCTAssertEqual((0..<2).map(transport.delivery), [first, second])
    XCTAssertEqual((0..<2).map(transport.steps), [["one"], ["two"]])
    XCTAssertEqual(reports?.map(\.slot), [slotA, slotB])
    XCTAssertEqual(queue.entries(now: time), [])
  }

  func testMoreThanTenAnswersOfADeliveryGoInMoreThanOnePost() {
    let (sender, transport, queue) = make()
    for index in 0..<12 { hold(queue, slotA, first, "s\(index)", at: Double(index)) }
    sender.flush()
    XCTAssertEqual(transport.steps(0), (0..<10).map { "s\($0)" }, "oldest first")
    transport.save(0)
    XCTAssertEqual(transport.steps(1), ["s10", "s11"])
    transport.save(1)
    XCTAssertEqual(transport.requests.count, 2)
    XCTAssertEqual(queue.entries(now: time), [])
  }

  func testASlotWithoutACredentialKeepsItsAnswersWhileTheOtherStillSends() {
    let (sender, transport, queue) = make(without: [slotA])
    hold(queue, slotA, first, "one")
    hold(queue, slotB, second, "two")
    var reports: [AskAnswerSender.Report]?
    sender.flush { reports = $0 }
    XCTAssertEqual(transport.requests.count, 1)
    XCTAssertEqual(transport.requests[0].url?.host, "\(slotB).example.net")
    transport.save(0)
    XCTAssertEqual(reports?.map(\.outcome), [.kept("no-credentials"), .results([AskAnswerResult(step: "two", status: .saved)])])
    XCTAssertEqual(queue.entries(now: time).map(\.slot), [slotA], "kept for the day a credential is there")
    XCTAssertTrue(lines.contains { $0.0 == "ask answers kept" && $0.1["reason"] as? String == "no-credentials" && $0.1["count"] as? Int == 1 })
  }

  func testTheDeliveryNamedFirstGoesBeforeTheRest() {
    let (sender, transport, queue) = make()
    hold(queue, slotA, first, "one")
    hold(queue, slotB, second, "two")
    sender.flush(.everything(first: AskAnswerSender.Target(slot: slotB, delivery: second)))
    XCTAssertEqual(transport.delivery(0), second)
    transport.save(0)
    XCTAssertEqual(transport.delivery(1), first)
  }

  func testAPassOfOneDeliverySendsNothingElse() {
    let (sender, transport, queue) = make()
    hold(queue, slotA, first, "one")
    hold(queue, slotB, second, "two")
    sender.flush(.delivery(AskAnswerSender.Target(slot: slotB, delivery: second)))
    transport.save(0)
    XCTAssertEqual(transport.requests.count, 1)
    XCTAssertEqual(queue.entries(now: time).map(\.delivery), [first])
  }

  func testPassesAskedForDuringARunRunOnceAfterIt() {
    let (sender, transport, queue) = make()
    hold(queue, slotA, first, "one")
    var answered = 0
    sender.flush { _ in answered += 1 }
    hold(queue, slotB, second, "two")
    sender.flush { _ in answered += 1 }
    sender.flush(.delivery(AskAnswerSender.Target(slot: slotB, delivery: second))) { _ in answered += 1 }
    XCTAssertEqual(transport.requests.count, 1, "nothing overlaps the pass in flight")
    transport.answer(0, 503)
    XCTAssertEqual(answered, 1)
    // One pass for the two that waited: everything, the delivery the tap named first.
    XCTAssertEqual(transport.requests.count, 2)
    XCTAssertEqual(transport.delivery(1), second)
    transport.save(1)
    XCTAssertEqual(transport.delivery(2), first)
    transport.answer(2, 503)
    XCTAssertEqual(answered, 3)
    XCTAssertEqual(transport.requests.count, 3, "and no third pass")
    // The sender is free again.
    sender.flush()
    XCTAssertEqual(transport.requests.count, 4)
  }

  func testWithoutAQueueThereIsNothingToSend() {
    let transport = Transport()
    let sender = AskAnswerSender(queue: nil, transport: transport, credentials: { _ in nil }, log: { _, _ in }, io: { $0() })
    var reports: [AskAnswerSender.Report]?
    sender.flush { reports = $0 }
    XCTAssertEqual(reports, [])
    XCTAssertEqual(transport.requests.count, 0)
  }

  func testNoLogLineNamesAStepAHostOrACredential() {
    let (sender, transport, queue) = make()
    hold(queue, slotA, first, "secret-step")
    sender.flush()
    transport.answer(0, 404, #"{"reason":"expired"}"#)
    XCTAssertFalse(lines.isEmpty)
    for line in lines {
      let text = line.0 + " " + line.1.map { "\($0.key)=\($0.value)" }.joined(separator: " ")
      for secret in ["secret-step", "example.net", "TOKEN"] { XCTAssertFalse(text.contains(secret), text) }
    }
  }

  /// A transport that answers from another thread, as the real one does, and takes every answer it is sent.
  private final class ThreadedTransport: CameraControls.Transport {
    private let lock = NSLock()
    private var sent: [String] = []
    private var inFlight = 0
    private var overlapped = false
    /// Run once, on the first request, before it is answered: the place a test asks for something in mid-run.
    var onFirstRequest: (() -> Void)?

    var posted: [String] { lock.lock(); defer { lock.unlock() }; return sent }
    var sawTwoRequestsAtOnce: Bool { lock.lock(); defer { lock.unlock() }; return overlapped }

    func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
      let delivery = request.url?.pathComponents.dropLast().last ?? ""
      let root = request.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
      let steps = (root?["answers"] as? [[String: Any]] ?? []).compactMap { $0["step"] as? String }
      lock.lock()
      let isFirst = sent.isEmpty
      sent.append(contentsOf: steps.map { "\(delivery)/\($0)" })
      inFlight += 1
      if inFlight > 1 { overlapped = true }
      let hook = isFirst ? onFirstRequest : nil
      lock.unlock()
      DispatchQueue.global().async { [self] in
        hook?()
        let results = steps.map { #"{"step":"\#($0)","status":"saved"}"# }.joined(separator: ",")
        lock.lock()
        inFlight -= 1
        lock.unlock()
        completion(LiveGrant.Response(status: 200, body: Data(#"{"results":[\#(results)]}"#.utf8)))
      }
    }
    func send(_ request: URLRequest, maxBodyBytes: Int, completion: @escaping (LiveGrant.Response) -> Void) {
      send(request, completion: completion)
    }
  }

  /// The real arrangement: the queue's files on a serial queue of their own, the hub answering from another thread,
  /// and passes asked for from many threads at once, one of them in the middle of a run.
  func testConcurrentPassesOnARealSerialQueueSendEveryAnswerOnceAndAllEnd() {
    let transport = ThreadedTransport()
    let queue = AskAnswerQueue(directory: directory)
    let storage = DispatchQueue(label: "ask-sender-spec")
    let sender = AskAnswerSender(
      queue: queue, transport: transport,
      credentials: { slot in ApiCredentials(endpoint: URL(string: "https://\(slot).example.net")!, token: "TOKEN-\(slot)", expiresAt: nil) },
      log: { _, _ in }, now: { [time] in time }, io: { storage.async(execute: $0) })
    for index in 0..<12 { hold(queue, slotA, first, "a\(index)", at: Double(index)) }
    for index in 0..<3 { hold(queue, slotB, second, "b\(index)", at: Double(index)) }

    let callers = 8
    let ended = expectation(description: "every pass asked for reports its end")
    ended.expectedFulfillmentCount = callers + 1
    ended.assertForOverFulfill = true
    // Asked for while the first request is in the air: the answer written here is on disk before the run ends, so a
    // pass that were dropped instead of run afterwards would leave it unsent.
    transport.onFirstRequest = { [self] in
      hold(queue, slotB, second, "late")
      sender.flush { _ in ended.fulfill() }
    }
    DispatchQueue.concurrentPerform(iterations: callers) { index in
      let scope: AskAnswerSender.Scope =
        index % 2 == 0 ? .everything(first: nil) : .delivery(AskAnswerSender.Target(slot: slotA, delivery: first))
      sender.flush(scope) { _ in ended.fulfill() }
    }
    wait(for: [ended], timeout: 10)

    let expected = (0..<12).map { "\(first)/a\($0)" } + (0..<3).map { "\(second)/b\($0)" } + ["\(second)/late"]
    XCTAssertEqual(transport.posted.sorted(), expected.sorted(), "every answer once, none twice")
    XCTAssertFalse(transport.sawTwoRequestsAtOnce, "one request at a time")
    XCTAssertEqual(storage.sync { queue.entries(now: time) }, [])

    // Nothing is left holding the sender: a pass asked for now still runs and ends.
    let again = expectation(description: "a later pass ends")
    hold(queue, slotA, first, "after")
    sender.flush { _ in again.fulfill() }
    wait(for: [again], timeout: 10)
    XCTAssertEqual(transport.posted.filter { $0 == "\(first)/after" }.count, 1)
    XCTAssertEqual(storage.sync { queue.entries(now: time) }, [])
  }
}
