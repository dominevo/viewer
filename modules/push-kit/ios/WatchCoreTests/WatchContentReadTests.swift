import XCTest

@testable import PushKitCore
@testable import WatchCore

/// The read of a notification's content on the watch (planning#1550): retry, scene and stale answers.
@MainActor
final class WatchContentReadTests: XCTestCase {
  /// A hub that answers when the spec says so, and does not notice a cancelled request.
  private final class Hub: @unchecked Sendable {
    private let lock = NSLock()
    private var waiting: [Int: CheckedContinuation<WatchReview.Reply, Never>] = [:]
    private var _asked: [String] = []
    private var _cancelled: Set<Int> = []
    private var _slept: [TimeInterval] = []
    var asked: [String] { lock.withLock { _asked } }
    var cancelled: Set<Int> { lock.withLock { _cancelled } }
    var slept: [TimeInterval] { lock.withLock { _slept } }

    func fetch(_ path: String) async -> WatchReview.Reply {
      let index = lock.withLock {
        _asked.append(path)
        return _asked.count - 1
      }
      return await withTaskCancellationHandler {
        await withCheckedContinuation { continuation in lock.withLock { waiting[index] = continuation } }
      } onCancel: {
        lock.withLock { _ = _cancelled.insert(index) }
      }
    }

    func sleep(_ seconds: TimeInterval) async throws {
      lock.withLock { _slept.append(seconds) }
      try Task.checkCancellation()
    }

    func answer(_ index: Int, _ reply: WatchReview.Reply) async {
      await settle { self.lock.withLock { self.waiting[index] != nil } }
      let continuation = lock.withLock { waiting.removeValue(forKey: index) }
      XCTAssertNotNil(continuation, "request \(index) was never made")
      continuation?.resume(returning: reply)
      await settle { false }
    }

    /// Lets the tasks run until `done`, or for a bounded number of turns.
    func settle(_ done: () -> Bool) async {
      for _ in 0..<200 where !done() { try? await Task.sleep(nanoseconds: 200_000) }
    }
  }

  private let path = "content/one"
  private let busy = WatchReview.Reply.response(status: 503, body: Data())

  private func fixture(_ name: String) throws -> Data {
    let ios = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    return try Data(contentsOf: ios.appendingPathComponent("Tests/Fixtures/content/\(name).json"))
  }
  private func whole(_ name: String) throws -> WatchReview.Reply { .response(status: 200, body: try fixture(name)) }
  private func shown(_ name: String) throws -> NotificationContentLoad.Phase { .shown(try NotificationContentWire.decode(fixture(name)).get()) }

  private func make(_ hub: Hub) -> WatchContentRead {
    WatchContentRead(fetch: { await hub.fetch($0) }, sleep: { try await hub.sleep($0) })
  }

  func testAReadShowsItsAnswerAndSaysEveryChange() async throws {
    let hub = Hub()
    let read = make(hub)
    var phases: [NotificationContentLoad.Phase] = []
    read.onChange = { phases.append($0) }
    read.start(path: path)
    await hub.answer(0, try whole("alarm-refused"))
    XCTAssertEqual(hub.asked, [path])
    XCTAssertEqual(phases, [.loading, try shown("alarm-refused")])
    XCTAssertEqual(read.phase, try shown("alarm-refused"))
  }

  func testAPushWithNoContentAsksNothing() async {
    let hub = Hub()
    let read = make(hub)
    read.start(path: nil)
    read.sceneActive()
    await hub.settle { !hub.asked.isEmpty }
    XCTAssertEqual(hub.asked, [])
    XCTAssertEqual(read.phase, .none)
  }

  func testABusyHubIsAskedAgainAfterOneAndThreeSecondsThenNoMore() async {
    let hub = Hub()
    let read = make(hub)
    read.start(path: path)
    for index in 0..<3 {
      XCTAssertEqual(read.phase, .loading)
      await hub.answer(index, busy)
    }
    XCTAssertEqual(hub.slept, [1, 3])
    XCTAssertEqual(hub.asked.count, 3)
    XCTAssertEqual(read.phase, .refused(.unavailable))
  }

  func testAnyOtherFailureIsNotAskedAgain() async {
    let hub = Hub()
    let read = make(hub)
    read.start(path: path)
    await hub.answer(0, .unreachable)
    XCTAssertEqual(hub.asked.count, 1)
    XCTAssertEqual(read.phase, .refused(.unavailable))
  }

  /// A cancelled request answers as an unreachable hub: that is no refusal, and the read starts over with the scene.
  func testAReadCutByTheSceneStartsOverWhenTheSceneIsBack() async throws {
    let hub = Hub()
    let read = make(hub)
    read.start(path: path)
    await hub.settle { hub.asked.count == 1 }
    read.sceneEnded()
    await hub.settle { hub.cancelled == [0] }
    XCTAssertEqual(hub.cancelled, [0], "the request itself is cancelled")
    await hub.answer(0, .unreachable)
    XCTAssertEqual(read.phase, .loading, "the answer of a cut read is not one")
    read.sceneActive()
    await hub.answer(1, try whole("alarm-armed"))
    XCTAssertEqual(read.phase, try shown("alarm-armed"))
  }

  func testTheOldAnswerOfACutReadDoesNotEndTheNewOne() async throws {
    let hub = Hub()
    let read = make(hub)
    read.start(path: path)
    await hub.settle { hub.asked.count == 1 }
    read.sceneEnded()
    read.sceneActive()
    await hub.settle { hub.asked.count == 2 }
    await hub.answer(0, .unreachable)
    XCTAssertEqual(read.phase, .loading)
    await hub.answer(1, try whole("alarm-armed"))
    XCTAssertEqual(read.phase, try shown("alarm-armed"))
  }

  func testAWaitCutByTheSceneAsksNoMore() async {
    let hub = Hub()
    let read = make(hub)
    read.start(path: path)
    await hub.settle { hub.asked.count == 1 }
    read.sceneEnded()
    await hub.answer(0, busy)
    XCTAssertEqual(hub.asked.count, 1)
    XCTAssertEqual(read.phase, .loading)
  }

  func testARunningOrAnsweredReadIsNotStartedAgain() async throws {
    for (reply, phase) in [
      (try whole("alarm-refused"), try shown("alarm-refused")), (.response(status: 404, body: Data()), .refused(.gone)),
      (.unreachable, .refused(.unavailable)),
    ] as [(WatchReview.Reply, NotificationContentLoad.Phase)] {
      let hub = Hub()
      let read = make(hub)
      read.start(path: path)
      read.sceneActive()
      await hub.answer(0, reply)
      XCTAssertEqual(read.phase, phase)
      read.sceneEnded()
      XCTAssertEqual(read.phase, phase, "what was drawn stays")
      read.sceneActive()
      await hub.settle { hub.asked.count > 1 }
      XCTAssertEqual(hub.asked.count, 1)
      XCTAssertEqual(read.phase, phase)
    }
  }
}
