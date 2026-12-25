import Foundation
import Network

/// Answers every request with one text, and remembers what it was sent.
final class LocalServer {
  private let listener: NWListener
  private let lock = NSLock()
  private var requests: [String] = []
  private var left = 0
  let port: UInt16

  var heard: [String] {
    lock.lock()
    defer { lock.unlock() }
    return requests
  }

  /// How many went away without waiting for an answer.
  var abandoned: Int {
    lock.lock()
    defer { lock.unlock() }
    return left
  }

  /// nil = no answer: the connection stays open.
  init(answer: @escaping (String) -> String?) throws {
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

  private func read(_ connection: NWConnection, had: Data, answer: @escaping (String) -> String?) {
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
      guard let reply = answer(text) else { return self?.watch(connection) ?? () }
      connection.send(content: Data(reply.utf8), completion: .contentProcessed { _ in connection.cancel() })
    }
  }

  private func watch(_ connection: NWConnection) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { [weak self] _, _, ended, error in
      guard ended || error != nil else {
        self?.watch(connection)
        return
      }
      self?.lock.lock()
      self?.left += 1
      self?.lock.unlock()
      connection.cancel()
    }
  }
}
