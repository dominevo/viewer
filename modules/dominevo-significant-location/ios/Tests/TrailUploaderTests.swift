import XCTest

@testable import SignificantLocationCore

/// The real uploader and a real session over a local server. A session of the ordinary kind stands in for the one in
/// the background, which the system gives only to an app.
final class TrailUploaderTests: XCTestCase {
  private var folder = URL(fileURLWithPath: "/")

  override func setUp() {
    folder = FileManager.default.temporaryDirectory.appendingPathComponent("uploader-\(UUID().uuidString)")
  }
  override func tearDown() { try? FileManager.default.removeItem(at: folder) }

  private func uploader() -> TrailUploader {
    TrailUploader(
      directory: folder,
      makeConfiguration: { seconds in
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForResource = seconds
        return config
      },
      makeRequest: { url, token in
        var request = UploadTransfer.request(url: "https://hub.test", token: token)
        request?.url = URL(string: url)
        return request
      })
  }
  private func ok(_ body: String) -> String {
    "HTTP/1.1 200 OK\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)"
  }
  private func files() -> [String] { (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? [] }

  private func start(_ uploader: TrailUploader, _ id: String, _ server: LocalServer, seconds: Double = 60) -> Bool {
    let done = expectation(description: "start \(id)")
    var began = false
    uploader.start(uploadId: id, hubId: "hub-a", url: "http://127.0.0.1:\(server.port)/p", token: "t", body: "points-\(id)", seconds: seconds) {
      began = $0
      done.fulfill()
    }
    wait(for: [done], timeout: 5)
    return began
  }
  private func read(_ uploader: TrailUploader) -> UploadEntry? {
    let done = expectation(description: "read")
    var entry: UploadEntry?
    uploader.read {
      entry = (try? $0.get()) ?? nil
      done.fulfill()
    }
    wait(for: [done], timeout: 5)
    return entry
  }
  private func cancel(_ uploader: TrailUploader, _ hub: String = "hub-a") {
    let done = expectation(description: "cancel")
    uploader.cancel(hubId: hub) {
      XCTAssertNil($0)
      done.fulfill()
    }
    wait(for: [done], timeout: 5)
  }
  private func finished(_ uploader: TrailUploader) -> UploadEntry? {
    for _ in 0..<50 {
      let entry = read(uploader)
      if entry?.state != .queued { return entry }
      Thread.sleep(forTimeInterval: 0.05)
    }
    return nil
  }
  private func waitFor(_ what: () -> Bool) {
    for _ in 0..<100 where !what() { Thread.sleep(forTimeInterval: 0.02) }
    XCTAssertTrue(what())
  }

  func testItSendsTheBodyOnceAndKeepsWhatWasAnswered() throws {
    let server = try LocalServer { _ in self.ok("yes") }
    let uploader = uploader()
    XCTAssertTrue(start(uploader, "u1", server))
    let entry = finished(uploader)
    XCTAssertEqual([entry?.uploadId, entry?.answer, entry?.status.map(String.init)], ["u1", "yes", "200"])
    XCTAssertEqual(server.heard.count, 1)
    XCTAssertEqual(files(), [UploadLedger.entryFile], "the positions are gone")
  }

  func testARefusalIsAnAnswerToo() throws {
    let server = try LocalServer { _ in "HTTP/1.1 401 No\r\nContent-Length: 0\r\nConnection: close\r\n\r\n" }
    let uploader = uploader()
    XCTAssertTrue(start(uploader, "u1", server))
    XCTAssertEqual(finished(uploader)?.status, 401)
  }

  func testOneThatRunsOutOfTimeHasNoStatus() throws {
    let server = try LocalServer { _ in nil }
    let uploader = uploader()
    XCTAssertTrue(start(uploader, "u1", server, seconds: 1))
    let entry = finished(uploader)
    XCTAssertEqual(entry?.state, .finished)
    XCTAssertNil(entry?.status)
  }

  func testOneUnderWayIsStillThereAndASecondIsRefused() throws {
    let server = try LocalServer { _ in nil }
    let uploader = uploader()
    XCTAssertTrue(start(uploader, "u1", server))
    XCTAssertEqual(read(uploader)?.state, .queued)
    XCTAssertFalse(start(uploader, "u2", server))
    XCTAssertEqual(read(uploader)?.uploadId, "u1")
    cancel(uploader)
  }

  func testCancelledItLeavesNothingAndItsLateAnswerIsNotKept() throws {
    let gate = DispatchSemaphore(value: 0)
    let server = try LocalServer { _ in
      gate.wait()
      return self.ok("yes")
    }
    let uploader = uploader()
    XCTAssertTrue(start(uploader, "u1", server))
    waitFor { !server.heard.isEmpty }
    cancel(uploader)
    XCTAssertEqual(files(), [])
    gate.signal()
    Thread.sleep(forTimeInterval: 0.2)
    XCTAssertNil(read(uploader))
    XCTAssertEqual(files(), [])
  }

  func testCancelledTheRequestItselfEnds() throws {
    let server = try LocalServer { _ in nil }
    let uploader = uploader()
    XCTAssertTrue(start(uploader, "u1", server))
    waitFor { !server.heard.isEmpty }
    XCTAssertEqual(server.abandoned, 0)
    cancel(uploader)
    waitFor { server.abandoned == 1 }
  }

  func testAnotherHubDoesNotCancelIt() throws {
    let server = try LocalServer { _ in nil }
    let uploader = uploader()
    XCTAssertTrue(start(uploader, "u1", server))
    cancel(uploader, "hub-b")
    XCTAssertEqual(read(uploader)?.state, .queued)
    cancel(uploader)
  }

  func testAfterACancelTheNextOneGoes() throws {
    let server = try LocalServer { _ in self.ok("yes") }
    let slow = try LocalServer { _ in nil }
    let uploader = uploader()
    XCTAssertTrue(start(uploader, "u1", slow))
    cancel(uploader)
    XCTAssertTrue(start(uploader, "u2", server))
    XCTAssertEqual(finished(uploader)?.uploadId, "u2")
  }

  func testAQueuedOneTheSystemDoesNotKnowIsDropped() throws {
    let left = UploadLedger(directory: folder)
    _ = try left.begin(uploadId: "u1", hubId: "hub-a", body: Data("points".utf8), seconds: 60)
    XCTAssertNil(read(uploader()))
    XCTAssertEqual(files(), [])
  }

  func testALaunchFinishesTheCancelOfTheLastRun() throws {
    let left = UploadLedger(directory: folder)
    _ = try left.begin(uploadId: "u1", hubId: "hub-a", body: Data("points".utf8), seconds: 60)
    _ = try left.markCancelled(hubId: "hub-a")
    uploader().resume()
    waitFor { self.files().isEmpty }
  }

  func testAForeignSessionsHandlerIsAnsweredAtOnce() {
    var calls = 0
    uploader().handleEvents(identifier: "theirs") { calls += 1 }
    XCTAssertEqual(calls, 1)
    XCTAssertEqual(files(), [])
  }
}
