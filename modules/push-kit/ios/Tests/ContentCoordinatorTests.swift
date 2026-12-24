import XCTest

@testable import PushKitCore

/// What is drawn for the notification on screen, and when (planning#1502): the content area loads next to the media,
/// shows only a whole answer, drops a late one, and falls back to title and text on every failure.
final class ContentCoordinatorTests: XCTestCase {
  private let ref = "dlv_AbCdEfGhIjKlMnOpQrStUv"
  private lazy var path = "content/\(ref)"
  private let credentials = ApiCredentials(endpoint: URL(string: "https://hub.example.com")!, token: "DEVICE-TOKEN", expiresAt: nil)

  /// Holds each request's completion until the test answers it, in any order.
  private final class Transport: CameraControls.Transport {
    var requests: [URLRequest] = []
    var pending: [(LiveGrant.Response) -> Void] = []
    func send(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
      requests.append(request)
      pending.append(completion)
    }
    func answer(_ index: Int, _ status: Int?, _ body: Data = Data()) {
      pending[index](LiveGrant.Response(status: status, body: body))
    }
  }

  private final class Clock {
    var time = Date(timeIntervalSince1970: 1_000)
    func advance(ms: Int) { time = time.addingTimeInterval(Double(ms) / 1000) }
  }

  private struct Line: Equatable {
    let message: String
    let reason: String?
    let delivery: String?
    let clipped: Bool?
    let ms: Int?
    var source: String?
  }

  private let slot = PushSlot.hub(key: "a")

  private func make(cache: NotificationContentCache? = nil) -> (ContentCoordinator, Transport, Clock, () -> [Line], () -> Int) {
    let transport = Transport()
    let clock = Clock()
    var lines: [Line] = []
    var changes = 0
    let coordinator = ContentCoordinator(
      transport: transport, cache: cache,
      log: { message, fields in
        lines.append(
          Line(
            message: message, reason: fields["reason"] as? String, delivery: fields["delivery"] as? String,
            clipped: fields["clipped"] as? Bool, ms: fields["ms"] as? Int, source: fields["source"] as? String))
      },
      now: { clock.time }, onMain: { $0() })
    coordinator.onChange = { changes += 1 }
    return (coordinator, transport, clock, { lines }, { changes })
  }

  private func body() throws -> Data { try Fixtures.data("content/calendar-timed.json") }
  private func content() throws -> NotificationContent { try NotificationContentWire.decode(body()).get() }

  // MARK: shown

  func testAnAnswerIsDrawnOnlyOnceItArrivedAndNothingBefore() throws {
    let (coordinator, transport, _, lines, changes) = make()
    XCTAssertEqual(coordinator.display, .none)
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    XCTAssertEqual(coordinator.display, .loading)
    XCTAssertEqual(transport.requests.count, 1)
    XCTAssertTrue(transport.requests[0].url?.path.hasSuffix("/content/\(ref)") == true)
    XCTAssertEqual(transport.requests[0].value(forHTTPHeaderField: "Authorization"), "Bearer DEVICE-TOKEN")
    XCTAssertEqual(changes(), 0)
    transport.answer(0, 200, try body())
    XCTAssertEqual(coordinator.display, .shown(try content()))
    XCTAssertEqual(changes(), 1)
    XCTAssertTrue(lines().isEmpty, "a shown outcome is logged when it is drawn, with its clipped flag")
  }

  func testTheShownOutcomeIsOneLineWithTheClippedFlagAndTheTime() throws {
    let (coordinator, transport, clock, lines, _) = make()
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    clock.advance(ms: 180)
    transport.answer(0, 200, try body())
    clock.advance(ms: 20)
    coordinator.drawn(clipped: true)
    coordinator.drawn(clipped: true)
    XCTAssertEqual(lines(), [Line(message: "content shown", reason: nil, delivery: ref, clipped: true, ms: 200, source: "hub")])
  }

  func testAChangedClippedFlagIsLoggedOnceWhenItChanges() throws {
    let (coordinator, transport, clock, lines, _) = make()
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    transport.answer(0, 200, try body())
    coordinator.drawn(clipped: false)
    coordinator.drawn(clipped: false)
    clock.advance(ms: 50)
    coordinator.drawn(clipped: true)
    coordinator.drawn(clipped: true)
    coordinator.drawn(clipped: false)
    XCTAssertEqual(
      lines().map { [$0.message, "\($0.clipped ?? false)"] },
      [["content shown", "false"], ["content resized", "true"], ["content resized", "false"]])
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    transport.answer(1, 200, try body())
    coordinator.drawn(clipped: false)
    XCTAssertEqual(lines().last?.message, "content shown", "a new read reports afresh")
  }

  func testDrawnBeforeTheAnswerOrAfterAReplacementLogsNothing() throws {
    let (coordinator, transport, _, lines, _) = make()
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    coordinator.drawn(clipped: false)
    transport.answer(0, 200, try body())
    coordinator.replaced()
    coordinator.drawn(clipped: false)
    XCTAssertTrue(lines().isEmpty)
  }

  // MARK: the kept file

  private func cache() -> NotificationContentCache {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("cc-\(UUID().uuidString)", isDirectory: true)
    addTeardownBlock { try? FileManager.default.removeItem(at: url) }
    return NotificationContentCache(directory: url)
  }

  func testAKeptFileIsDrawnAtOnceWithoutARequestOrACredential() throws {
    let cache = cache()
    cache.write(try body(), slot: slot, path: path, readAt: Date())
    for credentials in [credentials, nil] {
      let (coordinator, transport, clock, lines, changes) = make(cache: cache)
      coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
      XCTAssertEqual(coordinator.display, .shown(try content()))
      XCTAssertEqual(changes(), 1)
      XCTAssertTrue(transport.requests.isEmpty)
      clock.advance(ms: 7)
      coordinator.drawn(clipped: false)
      XCTAssertEqual(
        lines(), [Line(message: "content shown", reason: nil, delivery: ref, clipped: false, ms: 7, source: "file")])
    }
  }

  func testAnotherHubsFileIsNotDrawn() throws {
    let cache = cache()
    cache.write(try body(), slot: PushSlot.hub(key: "b"), path: path, readAt: Date())
    let (coordinator, transport, _, _, _) = make(cache: cache)
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    XCTAssertEqual(coordinator.display, .loading)
    XCTAssertEqual(transport.requests.count, 1)
  }

  func testWithoutAFileTheHubsAnswerIsDrawnAndKeptForTheNextOpening() throws {
    let cache = cache()
    let (coordinator, transport, _, lines, _) = make(cache: cache)
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    transport.answer(0, 200, try body())
    coordinator.drawn(clipped: false)
    XCTAssertEqual(lines().last?.source, "hub")
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    coordinator.drawn(clipped: false)
    XCTAssertEqual(lines().last?.source, "file")
    XCTAssertEqual(transport.requests.count, 1)
  }

  func testAHubReadAfterAFileReadSaysHub() throws {
    let cache = cache()
    cache.write(try body(), slot: slot, path: path, readAt: Date())
    let (coordinator, transport, _, lines, _) = make(cache: cache)
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    coordinator.drawn(clipped: false)
    let next = "content/dlv_\(String(repeating: "Z", count: 22))"
    coordinator.start(path: next, slot: slot, credentials: credentials, supported: true)
    transport.answer(0, 200, try body())
    coordinator.drawn(clipped: false)
    XCTAssertEqual(lines().map(\.source), ["file", "hub"])
  }

  func testAFilePastItsAgeIsNotDrawnAndTheHubIsAsked() throws {
    let cache = cache()
    cache.write(try body(), slot: slot, path: path, readAt: Date())
    let late = NotificationContentCache(directory: cache.directory, now: { Date().addingTimeInterval(MediaCache.maxAge + 60) })
    let (coordinator, transport, _, _, _) = make(cache: late)
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    XCTAssertEqual(coordinator.display, .loading)
    transport.answer(0, 404, Data(#"{"reason":"expired"}"#.utf8))
    XCTAssertEqual(coordinator.display, .none)
  }

  func testARefusalAtTheOpeningKeepsNothing() throws {
    let cache = cache()
    let (coordinator, transport, _, _, _) = make(cache: cache)
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    transport.answer(0, 404, try body())
    XCTAssertEqual(coordinator.display, .none)
    XCTAssertNil(cache.read(slot: slot, path: path))
  }

  func testABuildThatCannotDrawTheAreaDoesNotDrawTheFileEither() throws {
    let cache = cache()
    cache.write(try body(), slot: slot, path: path, readAt: Date())
    let (coordinator, _, _, lines, _) = make(cache: cache)
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: false)
    XCTAssertEqual(coordinator.display, .none)
    XCTAssertEqual(lines().map(\.reason), ["unsupported-os"])
  }

  // MARK: late and replaced

  func testAnAnswerForAReplacedNotificationIsNeverDrawn() throws {
    let (coordinator, transport, _, lines, changes) = make()
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    coordinator.replaced()
    XCTAssertEqual(coordinator.display, .none)
    transport.answer(0, 200, try body())
    XCTAssertEqual(coordinator.display, .none)
    XCTAssertEqual(changes(), 0)
    XCTAssertTrue(lines().isEmpty, "a stale answer is not an outcome")
  }

  func testTheEarlierNotificationsLateAnswerNeverReplacesTheCurrentOne() throws {
    let (coordinator, transport, _, lines, _) = make()
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    XCTAssertEqual(transport.requests.count, 2)
    transport.answer(1, 200, try body())
    XCTAssertEqual(coordinator.display, .shown(try content()))
    transport.answer(0, 404)
    XCTAssertEqual(coordinator.display, .shown(try content()), "a late refusal of the first read changes nothing")
    XCTAssertTrue(lines().isEmpty)
  }

  func testTheEarlierAnswerArrivingFirstIsDroppedToo() throws {
    let (coordinator, transport, _, _, _) = make()
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    coordinator.start(path: nil, slot: slot, credentials: credentials, supported: true)
    XCTAssertEqual(coordinator.display, .none)
    transport.answer(0, 200, try body())
    XCTAssertEqual(coordinator.display, .none, "the second notification carries no content")
  }

  func testReplacedAfterShownReleasesTheArea() throws {
    let (coordinator, transport, _, _, _) = make()
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    transport.answer(0, 200, try body())
    coordinator.replaced()
    XCTAssertEqual(coordinator.display, .none)
  }

  // MARK: no content

  func testAPushWithoutAReferenceAsksNothingAndLogsNothing() {
    let (coordinator, transport, _, lines, changes) = make()
    coordinator.start(path: nil, slot: slot, credentials: credentials, supported: true)
    coordinator.start(path: nil, slot: slot, credentials: nil, supported: false)
    XCTAssertEqual(coordinator.display, .none)
    XCTAssertTrue(transport.requests.isEmpty)
    XCTAssertTrue(lines().isEmpty)
    XCTAssertEqual(changes(), 0)
  }

  // MARK: every failure falls back

  func testEachFailureLeavesTheNotificationAsItWasAndNamesTheReason() throws {
    let cases: [(Int?, Data, String)] = [
      (401, Data(), "unauthorized"), (403, Data(), "no-access"), (404, Data(), "gone"), (410, Data(), "gone"),
      (405, Data(), "unsupported-hub"), (500, Data(), "unavailable"), (503, Data(), "unavailable"),
      (nil, Data(), "unavailable"), (200, Data("not json".utf8), "not-json"),
      (200, Data(#"{"v":1}"#.utf8), "no-tree"),
      (200, Data(count: NotificationContentLimits.maxBytes + 1), "too-large"),
    ]
    for (status, payload, reason) in cases {
      let (coordinator, transport, clock, lines, changes) = make()
      coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
      clock.advance(ms: 40)
      transport.answer(0, status, payload)
      XCTAssertEqual(coordinator.display, .none, "\(String(describing: status)) \(reason)")
      XCTAssertEqual(lines(), [Line(message: "content unavailable", reason: reason, delivery: ref, clipped: nil, ms: 40)], reason)
      XCTAssertEqual(changes(), 1)
      coordinator.drawn(clipped: false)
      XCTAssertEqual(lines().count, 1, "a refused area is never reported as drawn")
    }
  }

  func testNoCredentialAsksNothingAndSaysSo() {
    let (coordinator, transport, _, lines, _) = make()
    coordinator.start(path: path, slot: slot, credentials: nil, supported: true)
    XCTAssertEqual(coordinator.display, .none)
    XCTAssertTrue(transport.requests.isEmpty)
    XCTAssertEqual(lines(), [Line(message: "content unavailable", reason: "no-credentials", delivery: ref, clipped: nil, ms: 0)])
  }

  func testAnInsecureEndpointIsRefusedWithoutARequest() {
    let (coordinator, transport, _, lines, _) = make()
    let insecure = ApiCredentials(endpoint: URL(string: "http://hub.example.com")!, token: "T", expiresAt: nil)
    coordinator.start(path: path, slot: slot, credentials: insecure, supported: true)
    XCTAssertEqual(coordinator.display, .none)
    XCTAssertTrue(transport.requests.isEmpty)
    XCTAssertEqual(lines().map(\.reason), ["unavailable"])
  }

  func testABuildThatCannotDrawTheAreaNeverAsksForIt() {
    let (coordinator, transport, _, lines, _) = make()
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: false)
    XCTAssertEqual(coordinator.display, .none)
    XCTAssertTrue(transport.requests.isEmpty)
    XCTAssertEqual(lines(), [Line(message: "content unavailable", reason: "unsupported-os", delivery: ref, clipped: nil, ms: 0)])
  }

  func testAUnauthorizedAnswerIsReportedOnceToTheCredentialHandler() throws {
    let (coordinator, transport, _, _, _) = make()
    var refused = 0
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true, onCredentialRefused: { _, _ in refused += 1 })
    transport.answer(0, 401, Data(#"{"reason":"revoked"}"#.utf8))
    XCTAssertEqual(refused, 1)
    XCTAssertEqual(coordinator.display, .none)
  }

  func testALogLineNeverCarriesTheHostTheTokenOrTheAnswersWords() throws {
    let (coordinator, transport, _, lines, _) = make()
    coordinator.start(path: path, slot: slot, credentials: credentials, supported: true)
    transport.answer(0, 500, Data("Meeting with Family at 10.0.0.5".utf8))
    let text = lines().map { "\($0)" }.joined()
    for forbidden in ["hub.example.com", "DEVICE-TOKEN", "Meeting", "Family", "10.0.0.5"] {
      XCTAssertFalse(text.contains(forbidden), forbidden)
    }
  }
}
