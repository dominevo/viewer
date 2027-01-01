import Network
import XCTest

@testable import PushKitCore

/// A hub that is slow to answer one request must not hold the next ones in the phone (planning#1819): the widgets' commands
/// and reads share one session, and a session opens only so many connections to one host before it queues the rest.
final class HubConnectionsTests: XCTestCase {
  /// A hub that takes every request and answers each one only after `delay`.
  private final class SlowHub: @unchecked Sendable {
    private let listener: NWListener
    private let queue = DispatchQueue(label: "slow-hub")
    private let lock = NSLock()
    private var arrivals: [Date] = []
    private var connections: [NWConnection] = []

    init(delay: TimeInterval) throws {
      listener = try NWListener(using: .tcp, on: .any)
      listener.newConnectionHandler = { [weak self] connection in self?.serve(connection, delay: delay) }
    }

    func start() async throws -> UInt16 {
      try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<UInt16, Error>) in
        listener.stateUpdateHandler = { [listener] state in
          switch state {
          case .ready:
            listener.stateUpdateHandler = nil
            continuation.resume(returning: listener.port?.rawValue ?? 0)
          case .failed(let error):
            listener.stateUpdateHandler = nil
            continuation.resume(throwing: error)
          default: break
          }
        }
        listener.start(queue: queue)
      }
    }

    func stop() {
      listener.cancel()
      lock.lock()
      defer { lock.unlock() }
      connections.forEach { $0.cancel() }
    }

    /// When each request reached the hub.
    var requestTimes: [Date] {
      lock.lock()
      defer { lock.unlock() }
      return arrivals
    }

    private func serve(_ connection: NWConnection, delay: TimeInterval) {
      lock.lock()
      connections.append(connection)
      lock.unlock()
      connection.start(queue: queue)
      connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, _, _ in
        guard let self, data?.isEmpty == false else { return }
        self.lock.lock()
        self.arrivals.append(Date())
        self.lock.unlock()
        self.queue.asyncAfter(deadline: .now() + delay) {
          let answer = "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}"
          connection.send(content: answer.data(using: .utf8), completion: .contentProcessed { _ in connection.cancel() })
        }
      }
    }
  }

  func testEveryRequestOfABurstReachesASlowHubAtOnce() async throws {
    let delay: TimeInterval = 2
    let hub = try SlowHub(delay: delay)
    let port = try await hub.start()
    defer { hub.stop() }
    let url = try XCTUnwrap(URL(string: "http://127.0.0.1:\(port)/"))
    let http = URLSessionHTTP(session: URLSessionHTTP.makeSession())
    let started = Date()
    // Three commands tapped in a row (a tile read and a run each) while a reload of the four widget kinds reads the hub.
    let burst = 12
    await withTaskGroup(of: Void.self) { group in
      for _ in 0..<burst {
        group.addTask { _ = try? await http.exchange(URLRequest(url: url)) }
      }
    }
    let times = hub.requestTimes
    XCTAssertEqual(times.count, burst)
    let last = try XCTUnwrap(times.max()).timeIntervalSince(started)
    XCTAssertLessThan(last, delay / 2, "a request waited in the phone for another one's answer")
  }
}
