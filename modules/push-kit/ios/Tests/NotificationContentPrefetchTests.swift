import XCTest

@testable import PushKitCore

/// The content area read when the push arrives and kept for the opening (planning#1502): what is stored, under which name,
/// what a refusal leaves behind, and how long the delivery waits.
final class NotificationContentPrefetchTests: XCTestCase {
  private let ref = "dlv_AbCdEfGhIjKlMnOpQrStUv"
  private lazy var path = "content/\(ref)"
  private let mine = PushSlot.hub(key: "a")
  private let other = PushSlot.hub(key: "b")
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "DEVICE-TOKEN", expiresAt: nil)
  private var directory: URL!

  override func setUp() {
    directory = FileManager.default.temporaryDirectory.appendingPathComponent("content-\(UUID().uuidString)", isDirectory: true)
  }

  override func tearDown() { try? FileManager.default.removeItem(at: directory) }

  private func body() throws -> Data { try Fixtures.data("content/calendar-timed.json") }
  private func content(_ data: Data) throws -> NotificationContent { try NotificationContentWire.decode(data).get() }
  private func files() -> [String] { ((try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []).sorted() }
  private func url(_ slot: PushSlot, _ path: String) throws -> URL {
    directory.appendingPathComponent(try XCTUnwrap(NotificationContentCache.fileName(slot: slot, path: path)))
  }

  private final class Stub: CameraControls.Transport {
    let answer: LiveGrant.Response?
    private(set) var requests: [URLRequest] = []
    private(set) var pending: ((LiveGrant.Response) -> Void)?
    init(_ answer: LiveGrant.Response?) { self.answer = answer }
    func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
      requests.append(request)
      if let answer { completion(answer) } else { pending = completion }
    }
  }

  /// One prefetch against `transport`, waited for.
  private func prefetch(
    _ transport: Stub, credentials: ApiCredentials?, elapsed: TimeInterval = 1, bound: TimeInterval = 4
  ) -> NotificationContentPrefetch.Report? {
    let done = expectation(description: "reported once")
    var got: NotificationContentPrefetch.Report?
    NotificationContentPrefetch.start(
      path: path, slot: mine, credentials: credentials, elapsed: elapsed, transport: transport,
      cache: NotificationContentCache(directory: directory), grace: DeliveryGrace(), bound: bound
    ) {
      got = $0
      done.fulfill()
    }
    wait(for: [done], timeout: 5)
    return got
  }

  // MARK: the file

  func testTheHubsOwnBytesAreKeptAndReadBack() throws {
    let cache = NotificationContentCache(directory: directory)
    XCTAssertNil(cache.read(slot: mine, path: path))
    XCTAssertTrue(cache.write(try body(), slot: mine, path: path, readAt: Date()))
    XCTAssertEqual(try Data(contentsOf: url(mine, path)), try body())
    XCTAssertEqual(cache.read(slot: mine, path: path), try content(body()))
  }

  func testTheSameDeliveryReferenceOfTwoHubsIsTwoContents() throws {
    let cache = NotificationContentCache(directory: directory)
    let theirs = try Fixtures.data("content/paged-two-lists.json")
    cache.write(try body(), slot: mine, path: path, readAt: Date())
    XCTAssertNil(cache.read(slot: other, path: path), "a hub never draws another hub's content")
    cache.write(theirs, slot: other, path: path, readAt: Date())
    XCTAssertEqual(cache.read(slot: mine, path: path), try content(body()))
    XCTAssertEqual(cache.read(slot: other, path: path), try content(theirs))
  }

  func testTheNameTellsNeitherTheHubNorTheDeliveryAndOnlyAContentReferenceHasOne() throws {
    let name = try XCTUnwrap(NotificationContentCache.fileName(slot: mine, path: path))
    XCTAssertFalse(name.contains(ref) || name.contains(mine.id))
    for wrong in ["controls/\(ref)", "content/\(ref)/answers", "content/../x", ref] {
      XCTAssertNil(NotificationContentCache.fileName(slot: mine, path: wrong), wrong)
      XCTAssertFalse(NotificationContentCache(directory: directory).write(try body(), slot: mine, path: wrong, readAt: Date()), wrong)
    }
    XCTAssertEqual(files(), [])
  }

  func testAFileTheDecoderRefusesIsRemovedAndIsAMiss() throws {
    let cache = NotificationContentCache(directory: directory)
    let half = try body().prefix(200)
    for bad in [Data(half), Data(), Data(#"{"v":99}"#.utf8), Data(count: NotificationContentLimits.maxBytes + 1)] {
      cache.write(try body(), slot: mine, path: path, readAt: Date())
      try bad.write(to: url(mine, path))
      XCTAssertNil(cache.read(slot: mine, path: path))
      XCTAssertEqual(files(), [], "\(bad.count) bytes")
    }
  }

  func testOnlyADrawableAnswerUnderTheCapIsWritten() throws {
    let cache = NotificationContentCache(directory: directory)
    // Valid JSON of a drawable content, over the cap only because of its trailing spaces.
    let padded = try body() + Data(repeating: 0x20, count: NotificationContentLimits.maxBytes)
    for bad in [Data("no".utf8), Data(#"{"v":1}"#.utf8), padded] {
      XCTAssertFalse(cache.write(bad, slot: mine, path: path, readAt: Date()))
    }
    XCTAssertEqual(files(), [])
  }

  // MARK: the bounds

  func testTheContentsAreBoundedAndTheOldestWrittenGo() throws {
    var clock = Date(timeIntervalSince1970: 2_000_000)
    let cache = NotificationContentCache(directory: directory, now: { clock })
    let paths = (0...NotificationContentCache.maxFiles).map { "content/dlv_\(String(format: "%022d", $0))" }
    for (index, each) in paths.dropLast().enumerated() {
      XCTAssertTrue(cache.write(try body(), slot: mine, path: each, readAt: Date()))
      try FileManager.default.setAttributes([.modificationDate: clock.addingTimeInterval(Double(index) - 1000)], ofItemAtPath: url(mine, each).path)
    }
    let foreign = directory.appendingPathComponent("controls-x.json")
    try Data("{}".utf8).write(to: foreign)
    XCTAssertNotNil(cache.read(slot: mine, path: paths[0]))
    clock = clock.addingTimeInterval(1)
    cache.write(try body(), slot: mine, path: paths[NotificationContentCache.maxFiles], readAt: Date())
    XCTAssertEqual(files().filter { $0.hasPrefix("content-") }.count, NotificationContentCache.maxFiles)
    XCTAssertNil(cache.read(slot: mine, path: paths[0]), "the oldest went, though it was just opened")
    XCTAssertNotNil(cache.read(slot: mine, path: paths[1]))
    XCTAssertNotNil(cache.read(slot: mine, path: paths[NotificationContentCache.maxFiles]))
    XCTAssertTrue(FileManager.default.fileExists(atPath: foreign.path), "another cache's files are not its own")
  }

  func testAFileIsValidForADayFromItsWriteHoweverRecentlyItWasRead() throws {
    let written = Date(timeIntervalSince1970: 2_000_000)
    var clock = written
    let cache = NotificationContentCache(directory: directory, now: { clock })
    cache.write(try body(), slot: mine, path: path, readAt: written)
    try FileManager.default.setAttributes([.modificationDate: written], ofItemAtPath: url(mine, path).path)
    clock = written.addingTimeInterval(MediaCache.maxAge - 60)
    XCTAssertNotNil(cache.read(slot: mine, path: path))
    clock = written.addingTimeInterval(MediaCache.maxAge + 60)
    XCTAssertNil(cache.read(slot: mine, path: path), "read two minutes ago, written more than a day ago")
    XCTAssertEqual(files(), [])
  }

  func testAContentWrittenMoreThanADayAgoGoesWithTheNextWrite() throws {
    let start = Date(timeIntervalSince1970: 2_000_000)
    let cache = NotificationContentCache(directory: directory, now: { start })
    let later = "content/dlv_\(String(repeating: "Z", count: 22))"
    cache.write(try body(), slot: mine, path: path, readAt: Date())
    try FileManager.default.setAttributes([.modificationDate: start.addingTimeInterval(-MediaCache.maxAge - 1)], ofItemAtPath: url(mine, path).path)
    cache.write(try body(), slot: mine, path: later, readAt: Date())
    XCTAssertEqual(files(), [try url(mine, later).lastPathComponent])
  }

  // MARK: the read when the push arrives

  func testAnAnswerIsStoredAndReportedByItsShape() throws {
    let stub = Stub(LiveGrant.Response(status: 200, body: try body()))
    let report = prefetch(stub, credentials: credentials)
    XCTAssertEqual(report?.outcome, "stored")
    XCTAssertEqual(report?.bytes, try body().count)
    XCTAssertEqual(stub.requests.map(\.httpMethod), ["GET"])
    XCTAssertTrue(stub.requests[0].url?.path.hasSuffix("/content/\(ref)") == true)
    XCTAssertEqual(NotificationContentCache(directory: directory).read(slot: mine, path: path), try content(body()))
    XCTAssertFalse(String(decoding: try Data(contentsOf: url(mine, path)), as: UTF8.self).contains("DEVICE-TOKEN"))
  }

  func testARefusalStoresNothingAndKeepsItsWord() throws {
    let cases: [(Int?, Data, String)] = [
      (404, Data(#"{"reason":"unknown"}"#.utf8), "gone"), (404, Data(#"{"reason":"expired"}"#.utf8), "gone"),
      // A refusal is never stored, whatever its body holds.
      (404, try body(), "gone"), (500, try body(), "unavailable"), (401, Data(), "unauthorized"), (403, Data(), "no-access"),
      (405, Data(), "unsupported-hub"), (nil, Data(), "unavailable"), (200, Data("no".utf8), "not-json"),
      (200, Data(count: NotificationContentLimits.maxBytes + 1), "too-large"),
    ]
    for (status, answer, word) in cases {
      XCTAssertEqual(prefetch(Stub(LiveGrant.Response(status: status, body: answer)), credentials: credentials)?.outcome, word)
      XCTAssertEqual(files(), [], word)
    }
  }

  func testNoCredentialOrNoTimeLeftAsksNothing() {
    let stub = Stub(nil)
    XCTAssertEqual(prefetch(stub, credentials: nil)?.outcome, "no-credentials")
    XCTAssertEqual(prefetch(stub, credentials: credentials, elapsed: 20)?.outcome, "no-time-left")
    XCTAssertTrue(stub.requests.isEmpty)
  }

  func testAnAnswerPastTheBoundIsDropped() throws {
    let stub = Stub(nil)
    XCTAssertEqual(prefetch(stub, credentials: credentials, bound: 0.05)?.outcome, "timeout")
    // The expectation would fail on a second report.
    stub.pending?(LiveGrant.Response(status: 200, body: try body()))
    XCTAssertEqual(files(), [])
  }

  // MARK: the delivery

  /// Answers `delay` after it was asked, or never.
  private final class Slow: CameraControls.Transport {
    let answer: LiveGrant.Response
    let delay: TimeInterval?
    private(set) var pending: ((LiveGrant.Response) -> Void)?
    init(_ answer: LiveGrant.Response, after delay: TimeInterval?) {
      self.answer = answer
      self.delay = delay
    }
    func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
      pending = completion
      guard let delay else { return }
      DispatchQueue.global().asyncAfter(deadline: .now() + delay) { [answer] in completion(answer) }
    }
  }

  /// A delivery with one content read: how long it waited, and what had been reported and kept when it went on.
  private func delivery(_ transport: Slow) async -> (waited: TimeInterval, outcome: String?, files: Int) {
    let grace = DeliveryGrace()
    var outcome: String?
    NotificationContentPrefetch.start(
      path: path, slot: mine, credentials: credentials, elapsed: 1, transport: transport,
      cache: NotificationContentCache(directory: directory), grace: grace
    ) { outcome = $0.outcome }
    let before = Date()
    await grace.join(extensionElapsed: 1)
    return (Date().timeIntervalSince(before), outcome, files().count)
  }

  func testAReadThatLandsInsideTheGraceIsStoredBeforeTheDelivery() async throws {
    let got = await delivery(Slow(LiveGrant.Response(status: 200, body: try body()), after: 0.2))
    XCTAssertEqual(got.outcome, "stored")
    XCTAssertEqual(got.files, 1)
    XCTAssertLessThan(got.waited, 0.8, "a landed read ends the wait")
  }

  func testAReadThatFailedEndsTheWaitAtOnce() async throws {
    let got = await delivery(Slow(LiveGrant.Response(status: 500, body: Data()), after: 0.1))
    XCTAssertEqual(got.outcome, "unavailable")
    XCTAssertLessThan(got.waited, 0.8)
  }

  func testAReadPastTheGraceIsDroppedAndTheDeliveryGoesOn() async throws {
    let transport = Slow(LiveGrant.Response(status: nil, body: Data()), after: nil)
    let got = await delivery(transport)
    XCTAssertEqual(got.outcome, "not-awaited")
    XCTAssertLessThan(got.waited, ControlsPreview.Budget.joinGrace * 1.5)
    transport.pending?(LiveGrant.Response(status: 200, body: try body()))
    XCTAssertEqual(files(), [])
  }

  /// The transport holds its caller, as a stuck connection could: preparing the notification goes on all the same.
  func testStartingTheReadNeverHoldsTheCaller() {
    final class Stuck: CameraControls.Transport {
      let gate = DispatchSemaphore(value: 0)
      let left = DispatchSemaphore(value: 0)
      func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
        _ = gate.wait(timeout: .now() + 2)
        left.signal()
      }
    }
    let stuck = Stuck()
    let before = Date()
    var reported = false
    NotificationContentPrefetch.start(
      path: path, slot: mine, credentials: credentials, elapsed: 1, transport: stuck,
      cache: NotificationContentCache(directory: directory), grace: DeliveryGrace()
    ) { _ in reported = true }
    XCTAssertLessThan(Date().timeIntervalSince(before), 1)
    XCTAssertFalse(reported)
    stuck.gate.signal()
    XCTAssertEqual(stuck.left.wait(timeout: .now() + 3), .success)
  }
}
