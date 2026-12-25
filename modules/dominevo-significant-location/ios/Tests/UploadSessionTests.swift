import Network
import XCTest

@testable import SignificantLocationCore

final class UploadSessionEventsTests: XCTestCase {
  private let events = UploadSessionEvents(identifier: "ours")

  func testAForeignSessionIsAnsweredAtOnce() {
    var calls = 0
    XCTAssertNil(events.handle("theirs") { calls += 1 })
    XCTAssertEqual(calls, 1)
    events.finish()
    XCTAssertEqual(calls, 1)
  }

  func testOursIsAnsweredOnceWhenItsEventsAreDelivered() {
    var calls = 0
    let ticket = events.handle("ours") { calls += 1 }
    XCTAssertEqual(calls, 0)
    events.finish()
    events.finish()
    ticket.map(events.expire)
    XCTAssertEqual(calls, 1)
  }

  func testOursIsAnsweredOnceWhenTheyNeverAre() {
    var calls = 0
    let ticket = events.handle("ours") { calls += 1 }
    ticket.map(events.expire)
    ticket.map(events.expire)
    events.finish()
    XCTAssertEqual(calls, 1)
  }

  func testAnOldLimitDoesNotAnswerForALaterEvent() {
    var calls: [String] = []
    let first = events.handle("ours") { calls.append("first") }
    events.finish()
    _ = events.handle("ours") { calls.append("second") }
    first.map(events.expire)
    XCTAssertEqual(calls, ["first"])
    events.finish()
    XCTAssertEqual(calls, ["first", "second"])
  }
}

final class UploadRequestTests: XCTestCase {
  func testOnlyHttps() {
    XCTAssertNil(UploadTransfer.request(url: "http://hub.test/trpc/p", token: "t"))
    XCTAssertNil(UploadTransfer.request(url: "", token: "t"))
    let request = UploadTransfer.request(url: "https://hub.test/trpc/p", token: "t")
    XCTAssertEqual(request?.httpMethod, "POST")
    XCTAssertEqual(request?.value(forHTTPHeaderField: "Authorization"), "Bearer t")
    XCTAssertEqual(request?.value(forHTTPHeaderField: "Content-Type"), "application/json")
    XCTAssertNil(request?.httpBody)
  }

  func testNeverLongerThanTwoHours() {
    XCTAssertEqual(UploadTransfer.lifetime(seconds: 600), 600)
    XCTAssertEqual(UploadTransfer.lifetime(seconds: 86_400), 7_200)
    XCTAssertNil(UploadTransfer.lifetime(seconds: 0))
    XCTAssertNil(UploadTransfer.lifetime(seconds: .nan))
  }

  func testTheSessionStartsTheAppAndKeepsNothing() {
    let config = UploadTransfer.configuration(seconds: 600)
    XCTAssertEqual(config.identifier, UploadTransfer.sessionIdentifier)
    XCTAssertEqual(config.timeoutIntervalForResource, 600)
    XCTAssertTrue(config.sessionSendsLaunchEvents)
    XCTAssertFalse(config.isDiscretionary)
    XCTAssertFalse(config.httpShouldSetCookies)
    XCTAssertNil(config.httpCookieStorage)
    XCTAssertNil(config.urlCache)
    XCTAssertNil(config.urlCredentialStorage)
  }

  /// A session in the background follows redirects without asking. The system must then leave the session token
  /// behind. (On a 307 or 308 it does send the body on; only the hub itself, behind its certificate, can ask for that.)
  func testARedirectDoesNotTakeTheTokenToAnotherOrigin() throws {
    let other = try LocalServer { _ in "HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n" }
    let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try Data("body".utf8).write(to: file)
    defer { try? FileManager.default.removeItem(at: file) }
    for code in [301, 302, 303, 307, 308] {
      let hub = try LocalServer { _ in
        "HTTP/1.1 \(code) Moved\r\nLocation: http://localhost:\(other.port)/x\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
      }
      var request = try XCTUnwrap(UploadTransfer.request(url: "https://hub.test/trpc/p", token: "probe"))
      request.url = URL(string: "http://127.0.0.1:\(hub.port)/trpc/p")
      let done = expectation(description: "\(code)")
      URLSession(configuration: .ephemeral).uploadTask(with: request, fromFile: file) { _, _, _ in done.fulfill() }.resume()
      wait(for: [done], timeout: 10)
      XCTAssertTrue(hub.heard.last?.contains("Bearer probe") ?? false, "\(code): the hub itself gets it")
      let moved = try XCTUnwrap(other.heard.last, "\(code): the redirect was followed")
      XCTAssertFalse(moved.contains("probe"), "\(code)")
    }
  }
}

final class WorkHoldsTests: XCTestCase {
  private var ended: [Int] = []
  private var expire: [() -> Void] = []
  private var next = 0
  private lazy var holds = WorkHolds<Int>(
    begin: { [unowned self] onExpire in
      self.next += 1
      self.expire.append(onExpire)
      return self.next > 2 ? nil : self.next
    },
    end: { [unowned self] in self.ended.append($0) })

  func testEachIsGivenBackOnce() throws {
    let first = try XCTUnwrap(holds.begin { _ in })
    let second = try XCTUnwrap(holds.begin { _ in })
    holds.end(first)
    holds.end(first)
    XCTAssertEqual(ended, [1])
    holds.end(second)
    XCTAssertEqual(ended, [1, 2])
  }

  func testTheSystemsLimitIsToldOnceAndNotAfterTheEnd() throws {
    var told: [Int] = []
    let first = try XCTUnwrap(holds.begin { told.append($0) })
    expire[0]()
    XCTAssertEqual(told, [first])
    holds.end(first)
    expire[0]()
    XCTAssertEqual([told.count, ended.count], [1, 1])
  }

  func testNoneWhenTheSystemRefuses() {
    _ = holds.begin { _ in }
    _ = holds.begin { _ in }
    XCTAssertNil(holds.begin { _ in })
  }
}

/// Answers every request with one text, and remembers what it was sent.
private final class LocalServer {
  private let listener: NWListener
  private let lock = NSLock()
  private var requests: [String] = []
  let port: UInt16

  var heard: [String] {
    lock.lock()
    defer { lock.unlock() }
    return requests
  }

  init(answer: @escaping (String) -> String) throws {
    listener = try NWListener(using: .tcp, on: .any)
    let ready = DispatchSemaphore(value: 0)
    listener.stateUpdateHandler = { if case .ready = $0 { ready.signal() } }
    let box = Handler()
    listener.newConnectionHandler = { box.accept?($0) }
    listener.start(queue: .global())
    guard ready.wait(timeout: .now() + 5) == .success, let bound = listener.port else { throw URLError(.cannotConnectToHost) }
    port = bound.rawValue
    box.accept = { [weak self] connection in
      connection.start(queue: .global())
      self?.read(connection, had: Data(), answer: answer)
    }
  }
  deinit { listener.cancel() }

  private final class Handler { var accept: ((NWConnection) -> Void)? }

  private func read(_ connection: NWConnection, had: Data, answer: @escaping (String) -> String) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { [weak self] data, _, ended, _ in
      let all = had + (data ?? Data())
      let text = String(decoding: all, as: UTF8.self)
      guard text.contains("\r\n\r\n") || ended else {
        self?.read(connection, had: all, answer: answer)
        return
      }
      self?.lock.lock()
      self?.requests.append(text)
      self?.lock.unlock()
      connection.send(content: Data(answer(text).utf8), completion: .contentProcessed { _ in connection.cancel() })
    }
  }
}
