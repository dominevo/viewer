import Foundation
import os

/// The send half of the walkie data plane: one WebSocket per talk, binary 20 ms µ-law frames up, `{"t":"end"}` last.
/// The credential travels in the `Authorization` header, never in the URL (planning#1305).
final class WalkieSendSocket: @unchecked Sendable {
  private let log = Logger(subsystem: "walkie", category: "send")
  private let task: URLSessionWebSocketTask
  /// The reason, and the HTTP status of the refused upgrade when the hub answered one (409: a second sender).
  private let onFailure: @Sendable (String, Int?) -> Void
  private let lock = NSLock()
  private var closed = false

  init(url: URL, token: String, onFailure: @escaping @Sendable (String, Int?) -> Void) {
    var request = URLRequest(url: url)
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    task = URLSession(configuration: .ephemeral).webSocketTask(with: request)
    self.onFailure = onFailure
  }

  private var failure = WalkieFailureLatch()

  func open() {
    lock.withLock { failure.reset() }
    task.resume()
  }

  func send(_ frame: Data) {
    // After the first failure further frames are dropped silently: one callback, one log line.
    guard !lock.withLock({ closed || failure.tripped }) else { return }
    task.send(.data(frame)) { [weak self] error in
      guard let self = self, let error = error,
        self.lock.withLock({ !self.closed && self.failure.trip() })
      else { return }
      self.log.error("send failed: \(error.localizedDescription, privacy: .public)")
      self.onFailure(error.localizedDescription, (self.task.response as? HTTPURLResponse)?.statusCode)
    }
  }

  /// Tells the hub the floor is released, then closes once the end message left (so queued frames are not cut).
  func end() {
    guard !lock.withLock({ let was = closed; closed = true; return was }) else { return }
    let task = self.task
    task.send(.string(WalkieWire.endMessage)) { _ in task.cancel(with: .normalClosure, reason: nil) }
  }

  func cancel() {
    lock.withLock { closed = true }
    task.cancel(with: .goingAway, reason: nil)
  }
}

/// The listen half: binary frames and the hub's text messages, read until `ended` or a failure.
final class WalkieListenSocket: @unchecked Sendable {
  private let log = Logger(subsystem: "walkie", category: "listen")
  private let task: URLSessionWebSocketTask
  private let onMessage: @Sendable (WalkieListenMessage) -> Void
  private let onFailure: @Sendable (String, Int?) -> Void
  private let lock = NSLock()
  private var closed = false

  /// `token` is the extension credential for the `Authorization` header; the listen token is already in `url`.
  init(
    url: URL, token: String?, onMessage: @escaping @Sendable (WalkieListenMessage) -> Void,
    onFailure: @escaping @Sendable (String, Int?) -> Void
  ) {
    var request = URLRequest(url: url)
    if let token = token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
    task = URLSession(configuration: .ephemeral).webSocketTask(with: request)
    self.onMessage = onMessage
    self.onFailure = onFailure
  }

  func open() {
    task.resume()
    receive()
  }

  private func receive() {
    task.receive { [weak self] result in
      guard let self = self, !self.lock.withLock({ self.closed }) else { return }
      switch result {
      case .failure(let error):
        self.log.error("listen failed: \(error.localizedDescription, privacy: .public)")
        self.onFailure(error.localizedDescription, (self.task.response as? HTTPURLResponse)?.statusCode)
      case .success(let message):
        let decoded: WalkieListenMessage
        switch message {
        case .data(let data): decoded = WalkieWire.decodeListen(binary: data)
        case .string(let text): decoded = WalkieWire.decodeListen(text: text)
        @unknown default: decoded = .ignored
        }
        if case .ended = decoded {
          self.onMessage(decoded)
          self.close()
          return
        }
        if decoded != .ignored { self.onMessage(decoded) }
        self.receive()
      }
    }
  }

  func close() {
    guard !lock.withLock({ let was = closed; closed = true; return was }) else { return }
    task.cancel(with: .normalClosure, reason: nil)
  }
}
