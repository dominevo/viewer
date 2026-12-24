import XCTest

@testable import PushKitCore

/// The answer block of the notification on screen (planning#1504): restored from the hub when it opens, fresh when that
/// fails, every answer written to the queue before it is sent, and what the hub says about each one.
final class AskCoordinatorTests: XCTestCase {
  private let ref = "dlv_AbCdEfGhIjKlMnOpQrStUv"
  private lazy var path = "content/\(ref)"
  private let token = "DEVICE-TOKEN"
  private var directory: URL!

  override func setUpWithError() throws {
    directory = FileManager.default.temporaryDirectory.appendingPathComponent("ask-\(UUID().uuidString)", isDirectory: true)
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
    func posted(_ index: Int) -> [[String: Any]] {
      guard let body = requests[index].httpBody, let root = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
      else { return [] }
      return root["answers"] as? [[String: Any]] ?? []
    }
  }

  private final class World {
    var time = Date(timeIntervalSince1970: 1_798_100_000)
    var timers: [() -> Void] = []
    var lines: [(String, [String: Any])] = []
    var changes = 0
    var hasCredentials = true
    var refused: [String] = []
  }

  private func block() throws -> AskBlock {
    try XCTUnwrap(NotificationContentWire.decode(try Fixtures.data("content/ask-word-and-preposition.json")).get().ask)
  }

  private func make(
    queued: Bool = true, io: @escaping AskAnswerSender.Executor = { $0() }
  ) -> (AskCoordinator, Transport, World, AskAnswerQueue) {
    let transport = Transport()
    let world = World()
    let queue = AskAnswerQueue(directory: directory)
    let token = self.token
    let coordinator = AskCoordinator(
      queue: queued ? queue : nil, transport: transport,
      credentials: { slot in
        // Each paired hub has its own address and its own credential: an answer must travel with its slot's.
        guard world.hasCredentials else { return nil }
        return slot == "legacy"
          ? ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: token, expiresAt: nil)
          : ApiCredentials(endpoint: URL(string: "https://\(slot).example.net")!, token: "TOKEN-\(slot)", expiresAt: nil)
      },
      onCredentialRefused: { slot in { _, _ in world.refused.append(slot) } },
      log: { world.lines.append(($0, $1)) }, now: { world.time }, onMain: { $0() },
      after: { _, work in world.timers.append(work) }, io: io)
    coordinator.onChange = { world.changes += 1 }
    return (coordinator, transport, world, queue)
  }

  private func stepID(_ coordinator: AskCoordinator) -> String? {
    if case .step(let step)? = coordinator.state?.phase { return step.id }
    return nil
  }

  private func marks(_ coordinator: AskCoordinator) -> [AskState.Mark] {
    if case .step(let step)? = coordinator.state?.phase { return step.choices.map(\.mark) }
    return []
  }

  // MARK: opening

  func testAContentWithoutABlockAsksNothingAndDrawsNothing() {
    let (coordinator, transport, world, _) = make()
    coordinator.start(block: nil, contentPath: path, slot: .legacy)
    XCTAssertNil(coordinator.state)
    XCTAssertEqual(transport.requests.count, 0)
    XCTAssertEqual(world.changes, 0)
  }

  func testTheStateIsReadFirstAndTheBlockOpensWhereThePersonLeftIt() throws {
    let (coordinator, transport, world, _) = make()
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    XCTAssertNil(coordinator.state, "nothing is drawn while the state is read, so nothing jumps")
    XCTAssertEqual(transport.requests.map(\.httpMethod), ["GET"])
    XCTAssertTrue(transport.requests[0].url?.path.hasSuffix("/content/\(ref)/answers") == true)
    XCTAssertEqual(transport.requests[0].value(forHTTPHeaderField: "Authorization"), "Bearer \(token)")
    transport.answer(0, 200, #"{"v":1,"answers":[{"step":"w:haus","choice":"a","at":1798100000000}]}"#)
    XCTAssertEqual(stepID(coordinator), "p:warten-auf")
    XCTAssertEqual(world.changes, 1)
  }

  func testAFailedReadStartsFreshAndAnsweringStillWorks() throws {
    let (coordinator, transport, _, queue) = make()
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    transport.answer(0, 503)
    XCTAssertEqual(stepID(coordinator), "w:haus")
    coordinator.choose("b")
    XCTAssertEqual(marks(coordinator), [.dimmed, .right, .dimmed])
    XCTAssertEqual(queue.entries(now: Date(timeIntervalSince1970: 1_798_100_000)).count, 1)
  }

  /// The content may come from a kept file: the hub's word on the delivery is then heard here for the first time.
  func testADeliveryTheHubEndedDrawsNoBlockAndTakesNoAnswer() throws {
    for reason in ["expired", "unknown"] {
      let (coordinator, transport, world, queue) = make()
      coordinator.start(block: try block(), contentPath: path, slot: .legacy)
      transport.answer(0, 404, #"{"reason":"\#(reason)"}"#)
      XCTAssertNil(coordinator.state, reason)
      XCTAssertNil(coordinator.reserving, "no place is held either")
      XCTAssertEqual(world.changes, 1, "the view is told")
      XCTAssertEqual(world.lines.last?.0, "ask closed")
      XCTAssertEqual(world.lines.last?.1["reason"] as? String, reason)
      world.timers[0]()
      coordinator.choose("b")
      XCTAssertNil(coordinator.state, "the deadline does not open it")
      XCTAssertEqual(queue.entries(now: world.time), [])
    }
  }

  func testTheHubsEndClosesABlockTheDeadlineAlreadyOpened() throws {
    let (coordinator, transport, world, _) = make()
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    world.timers[0]()
    coordinator.choose("b")
    transport.answer(0, 404, #"{"reason":"expired"}"#)
    XCTAssertNil(coordinator.state, "an answer that will not be taken is not shown as given")
  }

  func testAnyOtherFailedReadOpensTheBlockAndQueuesTheAnswer() throws {
    let others: [(Int?, String)] = [(503, #"{"reason":"expired"}"#), (429, ""), (nil, ""), (404, ""), (404, #"{"error":"Not Found"}"#)]
    for (status, body) in others {
      directory = directory.appendingPathComponent(UUID().uuidString, isDirectory: true)
      let (coordinator, transport, world, queue) = make()
      coordinator.start(block: try block(), contentPath: path, slot: .legacy)
      transport.answer(0, status, body)
      XCTAssertEqual(stepID(coordinator), "w:haus")
      coordinator.choose("b")
      XCTAssertEqual(queue.entries(now: world.time).count, 1)
    }
  }

  func testAReadThatDoesNotAnswerInTimeStartsFreshAndALateAnswerDoesNotMoveThePerson() throws {
    let (coordinator, transport, world, _) = make()
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    XCTAssertEqual(world.timers.count, 1)
    world.timers[0]()
    XCTAssertEqual(stepID(coordinator), "w:haus")
    coordinator.choose("b")
    transport.answer(0, 200, #"{"v":1,"answers":[{"step":"p:warten-auf","choice":"a","at":1798100000000}]}"#)
    XCTAssertEqual(stepID(coordinator), "w:haus", "they keep the step they are looking at")
    coordinator.advance()
    XCTAssertEqual(marks(coordinator), [.right, .dimmed, .dimmed], "the next one arrives answered")
  }

  func testTheDeadlineAfterAnAnswerChangesNothing() throws {
    let (coordinator, transport, world, _) = make()
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    transport.answer(0, 200, #"{"v":1,"answers":[{"step":"w:haus","choice":"a","at":1}]}"#)
    let changes = world.changes
    world.timers[0]()
    XCTAssertEqual(stepID(coordinator), "p:warten-auf")
    XCTAssertEqual(world.changes, changes)
  }

  func testWithoutACredentialTheBlockOpensFreshAtOnceAndKeepsTheAnswers() throws {
    let (coordinator, transport, world, queue) = make()
    world.hasCredentials = false
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    XCTAssertEqual(stepID(coordinator), "w:haus")
    coordinator.choose("a")
    XCTAssertEqual(transport.requests.count, 0)
    XCTAssertEqual(queue.entries(now: world.time).map(\.answer.step), ["w:haus"], "kept for the app to send")
  }

  func testAnAnswerStillInTheQueueIsShownWhenTheNotificationOpensAgain() throws {
    let (coordinator, transport, world, queue) = make()
    queue.enqueue(slot: "legacy", delivery: ref, answer: AskAnswer(step: "w:haus", choice: "a", at: 5), now: world.time)
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    transport.answer(0, nil)
    XCTAssertEqual(stepID(coordinator), "p:warten-auf", "answered offline before: not asked again")
  }

  // MARK: answering

  func testAnAnswerIsWrittenThenPostedAndRemovedWhenSaved() throws {
    let (coordinator, transport, world, queue) = make()
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    transport.answer(0, 200, #"{"v":1,"answers":[]}"#)
    world.time = world.time.addingTimeInterval(2)
    coordinator.choose("b")
    XCTAssertEqual(queue.entries(now: world.time).count, 1, "on disk before the request leaves")
    XCTAssertEqual(transport.requests.last?.httpMethod, "POST")
    let posted = transport.posted(1)
    XCTAssertEqual(posted.count, 1)
    XCTAssertEqual(posted[0]["step"] as? String, "w:haus")
    XCTAssertEqual(posted[0]["choice"] as? String, "b")
    XCTAssertEqual((posted[0]["at"] as? NSNumber)?.int64Value, 1_798_100_002_000, "the tap time, in epoch milliseconds")
    transport.answer(1, 200, #"{"results":[{"step":"w:haus","status":"saved","choice":"b"}]}"#)
    XCTAssertEqual(queue.entries(now: world.time), [])
    XCTAssertEqual(marks(coordinator), [.dimmed, .right, .dimmed])
  }

  func testAlreadyShowsTheChoiceThatStandsNotTheOneJustTapped() throws {
    let (coordinator, transport, world, queue) = make()
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    transport.answer(0, 503)
    coordinator.choose("b")
    XCTAssertEqual(marks(coordinator), [.dimmed, .right, .dimmed])
    transport.answer(1, 200, #"{"results":[{"step":"w:haus","status":"already","choice":"a"}]}"#)
    XCTAssertEqual(marks(coordinator), [.wrong, .answer, .dimmed])
    XCTAssertEqual(queue.entries(now: world.time), [])
  }

  func testAnAnswerTheHubDropsAsGoneClosesTheBlock() throws {
    for reason in ["expired", "unknown"] {
      let (coordinator, transport, world, queue) = make()
      coordinator.start(block: try block(), contentPath: path, slot: .legacy)
      transport.answer(0, 503)
      coordinator.choose("b")
      let changes = world.changes
      transport.answer(1, 404, #"{"reason":"\#(reason)"}"#)
      XCTAssertNil(coordinator.state, reason)
      XCTAssertEqual(world.changes, changes + 1, reason)
      XCTAssertEqual(queue.entries(now: world.time), [], reason)
    }
  }

  func testRefusedAndMalformedDropTheAnswerAndTheBlockStays() throws {
    for (status, body) in [(200, #"{"results":[{"step":"w:haus","status":"refused","reason":"unknown-step"}]}"#), (400, ""), (413, "")] {
      let (coordinator, transport, world, queue) = make()
      coordinator.start(block: try block(), contentPath: path, slot: .legacy)
      transport.answer(0, 503)
      coordinator.choose("b")
      transport.answer(1, status, body)
      XCTAssertEqual(queue.entries(now: world.time), [], "\(status)")
      XCTAssertEqual(marks(coordinator), [.dimmed, .right, .dimmed], "what the person saw stays (\(status))")
    }
  }

  func testUnavailableRateLimitedOfflineAndUnauthorizedKeepTheAnswer() throws {
    for status in [503, 429, nil, 401] as [Int?] {
      // A kept answer is on disk: each case starts from its own empty queue.
      directory = directory.appendingPathComponent(UUID().uuidString, isDirectory: true)
      let (coordinator, transport, world, queue) = make()
      coordinator.start(block: try block(), contentPath: path, slot: .legacy)
      transport.answer(0, 503)
      coordinator.choose("b")
      transport.answer(1, status, status == 401 ? #"{"reason":"expired"}"# : "")
      XCTAssertEqual(queue.entries(now: world.time).map(\.answer.step), ["w:haus"], "\(String(describing: status))")
      XCTAssertEqual(world.refused, status == 401 ? ["legacy"] : [], "a 401 is reported to the slot once")
    }
  }

  func testAKeptAnswerGoesWithTheNextOneInOnePost() throws {
    let (coordinator, transport, world, queue) = make()
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    transport.answer(0, 503)
    coordinator.choose("b")
    transport.answer(1, nil)
    coordinator.advance()
    coordinator.choose("a")
    XCTAssertEqual(Set(transport.posted(2).compactMap { $0["step"] as? String }), ["w:haus", "p:warten-auf"])
    transport.answer(
      2, 200, #"{"results":[{"step":"w:haus","status":"saved","choice":"b"},{"step":"p:warten-auf","status":"saved","choice":"a"}]}"#)
    XCTAssertEqual(queue.entries(now: world.time), [])
  }

  func testAnAnswerGivenWhileAPostIsInFlightIsSentRightAfterIt() throws {
    let (coordinator, transport, world, queue) = make()
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    transport.answer(0, 503)
    coordinator.choose("b")
    coordinator.advance()
    coordinator.choose("a")
    XCTAssertEqual(transport.requests.count, 2, "one request at a time")
    transport.answer(1, 200, #"{"results":[{"step":"w:haus","status":"saved","choice":"b"}]}"#)
    XCTAssertEqual(transport.requests.count, 3)
    XCTAssertEqual(transport.posted(2).compactMap { $0["step"] as? String }, ["p:warten-auf"])
    transport.answer(2, 200, #"{"results":[{"step":"p:warten-auf","status":"saved","choice":"a"}]}"#)
    XCTAssertEqual(queue.entries(now: world.time), [])
    XCTAssertEqual(transport.requests.count, 3)
  }

  func testTheAnswerIsOnDiskWhenTheTapReturnsAndIsPostedEvenIfTheBlockIsReleased() throws {
    // The queue's thread is held back: nothing it is asked to do runs until the test says so.
    var held: [() -> Void] = []
    func runHeld() { while !held.isEmpty { held.removeFirst()() } }
    var coordinator: AskCoordinator?
    let (transport, world, queue): (Transport, World, AskAnswerQueue) = {
      let made = make(io: { held.append($0) })
      coordinator = made.0
      return (made.1, made.2, made.3)
    }()
    coordinator?.start(block: try block(), contentPath: path, slot: .legacy)
    runHeld()
    transport.answer(0, 200, #"{"v":1,"answers":[]}"#)
    runHeld()
    coordinator?.choose("b")
    XCTAssertEqual(queue.entries(now: world.time).map(\.answer.step), ["w:haus"], "written by the tap itself, not by work still waiting")
    XCTAssertEqual(transport.requests.count, 1, "nothing sent yet: the pass has not run")
    weak var released = coordinator
    coordinator = nil
    XCTAssertNil(released, "the notification was put away")
    runHeld()
    XCTAssertEqual(transport.requests.last?.httpMethod, "POST")
    XCTAssertEqual(transport.posted(1).compactMap { $0["step"] as? String }, ["w:haus"])
    transport.answer(1, 200, #"{"results":[{"step":"w:haus","status":"saved","choice":"b"}]}"#)
    runHeld()
    XCTAssertEqual(queue.entries(now: world.time), [])
  }

  func testWithoutAQueueTheAnswerIsStillPosted() throws {
    let (coordinator, transport, _, _) = make(queued: false)
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    transport.answer(0, 503)
    coordinator.choose("b")
    XCTAssertEqual(transport.requests.last?.httpMethod, "POST")
    XCTAssertEqual(transport.posted(1).compactMap { $0["step"] as? String }, ["w:haus"])
  }

  func testChoosingTwiceSendsOnce() throws {
    let (coordinator, transport, _, _) = make()
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    transport.answer(0, 503)
    coordinator.choose("b")
    coordinator.choose("a")
    XCTAssertEqual(transport.requests.count, 2)
    XCTAssertEqual(transport.posted(1).compactMap { $0["choice"] as? String }, ["b"])
  }

  // MARK: other deliveries

  func testOpeningFlushesWhatOtherNotificationsLeftBehind() throws {
    let (coordinator, transport, world, queue) = make()
    let other = "dlv_ZZZZZZZZZZZZZZZZZZZZZZ"
    queue.enqueue(slot: "0123456789abcdef", delivery: other, answer: AskAnswer(step: "s", choice: "a", at: 1), now: world.time)
    coordinator.flushAll()
    XCTAssertEqual(transport.requests.count, 1)
    XCTAssertTrue(transport.requests[0].url?.path.hasSuffix("/content/\(other)/answers") == true)
    XCTAssertEqual(transport.requests[0].url?.host, "0123456789abcdef.example.net", "to the hub of the slot that got it")
    XCTAssertEqual(transport.requests[0].value(forHTTPHeaderField: "Authorization"), "Bearer TOKEN-0123456789abcdef")
    transport.answer(0, 404, #"{"reason":"expired"}"#)
    XCTAssertEqual(queue.entries(now: world.time), [])
  }

  func testATapSendsOnlyItsOwnDeliveryAndOpeningSendsItFirst() throws {
    let (coordinator, transport, world, queue) = make()
    let other = "dlv_ZZZZZZZZZZZZZZZZZZZZZZ"
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    transport.answer(0, 503)
    // Left by another notification after this one opened.
    queue.enqueue(slot: "0123456789abcdef", delivery: other, answer: AskAnswer(step: "s", choice: "a", at: 1), now: world.time)
    coordinator.choose("b")
    XCTAssertEqual(transport.requests.count, 2)
    XCTAssertTrue(transport.requests[1].url?.path.hasSuffix("/content/\(ref)/answers") == true)
    transport.answer(1, 503)
    XCTAssertEqual(transport.requests.count, 2, "a tap does not send what other deliveries left")
    // The same notification opened again: its own answer first, then the rest.
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    transport.answer(2, 503)
    XCTAssertEqual(transport.requests[3].url?.host, "hub.example.com")
    XCTAssertTrue(transport.requests[3].url?.path.hasSuffix("/content/\(ref)/answers") == true)
    transport.answer(3, 503)
    XCTAssertEqual(transport.requests[4].url?.host, "0123456789abcdef.example.net")
    XCTAssertTrue(transport.requests[4].url?.path.hasSuffix("/content/\(other)/answers") == true)
  }

  func testA404ThatIsNotTheRoutesOwnKeepsTheAnswer() throws {
    for body in ["", "<html>Not Found</html>", #"{"reason":"gone"}"#, #"{"error":"Not Found"}"#] {
      directory = directory.appendingPathComponent(UUID().uuidString, isDirectory: true)
      let (coordinator, transport, world, queue) = make()
      coordinator.start(block: try block(), contentPath: path, slot: .legacy)
      transport.answer(0, 503)
      coordinator.choose("b")
      transport.answer(1, 404, body)
      XCTAssertEqual(queue.entries(now: world.time).count, 1, body)
    }
  }

  // MARK: the place held while the state is read

  func testTheFreshBlockIsThereToMeasureUntilTheStateOpens() throws {
    let (coordinator, transport, _, _) = make()
    XCTAssertNil(coordinator.reserving)
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    XCTAssertNil(coordinator.state)
    XCTAssertEqual(coordinator.reserving, AskState(block: try block()))
    transport.answer(0, 200, #"{"v":1,"answers":[]}"#)
    XCTAssertNotNil(coordinator.state)
    XCTAssertNil(coordinator.reserving, "the real state took the place")
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    coordinator.replaced()
    XCTAssertNil(coordinator.reserving)
    coordinator.start(block: nil, contentPath: path, slot: .legacy)
    XCTAssertNil(coordinator.reserving, "nothing asked, nothing held")
  }

  // MARK: replaced

  func testAReplacedNotificationDropsLateAnswers() throws {
    let (coordinator, transport, world, _) = make()
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    coordinator.replaced()
    XCTAssertNil(coordinator.state)
    let changes = world.changes
    transport.answer(0, 200, #"{"v":1,"answers":[]}"#)
    world.timers.forEach { $0() }
    XCTAssertNil(coordinator.state)
    XCTAssertEqual(world.changes, changes)
    coordinator.choose("a")
    coordinator.advance()
    XCTAssertNil(coordinator.state)
  }

  // MARK: logs

  func testNoLogLineCarriesAWordAChoiceAStepAHostOrTheToken() throws {
    let (coordinator, transport, world, _) = make()
    coordinator.start(block: try block(), contentPath: path, slot: .legacy)
    transport.answer(0, 200, #"{"v":1,"answers":[]}"#)
    coordinator.choose("a")
    transport.answer(1, 200, #"{"results":[{"step":"w:haus","status":"already","choice":"b"}]}"#)
    coordinator.advance()
    coordinator.choose("c")
    transport.answer(2, 503)
    coordinator.advance()
    XCTAssertFalse(world.lines.isEmpty)
    let written = world.lines.map { "\($0.0) \($0.1)" }.joined(separator: "\n")
    for secret in ["haus", "Haus", "warten", "strada", "casa", "auf", "hub.example.com", token, "Bus"] {
      XCTAssertFalse(written.contains(secret), "\(secret) reached a log line")
    }
  }
}
