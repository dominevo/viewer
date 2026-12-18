import AVFoundation
import Foundation

/// Which audio session the socket run holds. TN3135 restricts low-level networking on watchOS for apps without an
/// active audio session; the second variant is the point of the probe.
enum WebSocketSessionVariant {
  case none
  case playAndRecord
  case longFormPlayback

  var title: String {
    switch self {
    case .none: return "WebSocket, no audio session (expected to fail on watchOS without long-form audio)"
    case .playAndRecord: return "WebSocket, playAndRecord (expected to fail on watchOS without long-form audio)"
    case .longFormPlayback: return "WebSocket, long-form playback session"
    }
  }

  var id: String {
    switch self {
    case .none: return "ws-none"
    case .playAndRecord: return "ws-play-record"
    case .longFormPlayback: return "ws-long-form"
    }
  }
}

/// Holds one URLSessionWebSocketTask open and records what the system did to it.
final class WebSocketProbe: NSObject, URLSessionWebSocketDelegate, URLSessionTaskDelegate, @unchecked Sendable {
  private let lock = NSLock()
  private var openedAt: Date?
  private var closedAt: Date?
  private var closeCode: Int?
  private var upgradeStatus: Int?
  private var failure: String?
  private var pingsSent = 0
  private var pingsAnswered = 0
  private var pingRoundTrips: [Double] = []
  private var serverPings = 0
  private var frames = 0

  private func locked<T>(_ body: () -> T) -> T {
    lock.lock()
    defer { lock.unlock() }
    return body()
  }

  func run(url: URL, variant: WebSocketSessionVariant, holdSeconds: Int) async -> ProbeResult {
    var result = ProbeResult(id: variant.id, title: variant.title, status: .running)
    var sessionNote: String?
    do {
      sessionNote = try Self.configureSession(variant)
    } catch {
      result.status = .unsupported
      result.error = "audio session refused: " + ProbeText.describe(error)
      return result
    }
    defer { if variant != .none { try? AVAudioSession.sharedInstance().setActive(false) } }

    let session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)
    let task = session.webSocketTask(with: url)
    task.resume()
    let started = Date()
    let receiver = Task { await self.receiveLoop(task) }

    var nextPing = 10.0
    while Date().timeIntervalSince(started) < Double(holdSeconds) {
      try? await Task.sleep(nanoseconds: 500_000_000)
      if Task.isCancelled { break }
      if locked({ closedAt != nil || failure != nil }) { break }
      // Never opened: do not wait out the whole hold for a socket the system refused.
      if locked({ openedAt == nil }) && Date().timeIntervalSince(started) > 15 { break }
      if locked({ openedAt != nil }) && Date().timeIntervalSince(started) >= nextPing {
        sendPing(task)
        nextPing += 10
      }
    }
    // Let the last ping answer before the verdict.
    if !Task.isCancelled { try? await Task.sleep(nanoseconds: 700_000_000) }
    let stillOpen = locked { openedAt != nil && closedAt == nil && failure == nil }
    task.cancel(with: .normalClosure, reason: nil)
    receiver.cancel()
    session.finishTasksAndInvalidate()

    return locked {
      let heldSeconds = openedAt.map { (closedAt ?? Date()).timeIntervalSince($0) } ?? 0
      result.metrics = [
        ProbeMetric(name: "opened", value: openedAt != nil ? "yes" : "no"),
        ProbeMetric(name: "upgrade status", value: upgradeStatus.map(String.init) ?? "none"),
        ProbeMetric(name: "held s", value: String(format: "%.1f", heldSeconds)),
        ProbeMetric(name: "pings answered", value: "\(pingsAnswered)/\(pingsSent)"),
        ProbeMetric(name: "ping rtt ms (max)", value: pingRoundTrips.max().map { String(format: "%.0f", $0) } ?? "-"),
        ProbeMetric(name: "server PING frames", value: "\(serverPings)"),
        ProbeMetric(name: "frames", value: "\(frames)"),
        ProbeMetric(name: "close code", value: closeCode.map(String.init) ?? "-"),
      ]
      if let sessionNote { result.metrics.append(ProbeMetric(name: "session", value: sessionNote)) }
      result.error = failure
      result.status = stillOpen && heldSeconds >= Double(holdSeconds) - 2 ? .pass : .fail
      return result
    }
  }

  private static func configureSession(_ variant: WebSocketSessionVariant) throws -> String? {
    let session = AVAudioSession.sharedInstance()
    switch variant {
    case .none:
      return nil
    case .playAndRecord:
      try session.setCategory(.playAndRecord, mode: .default, options: [])
      try session.setActive(true)
      return "active, \(session.category.rawValue)"
    case .longFormPlayback:
      try session.setCategory(.playback, mode: .default, policy: .longFormAudio, options: [])
      try session.setActive(true)
      return "active, \(session.category.rawValue) long-form"
    }
  }

  private func sendPing(_ task: URLSessionWebSocketTask) {
    let sentAt = Date()
    locked { pingsSent += 1 }
    task.sendPing { [weak self] error in
      guard let self else { return }
      self.locked {
        if error == nil {
          self.pingsAnswered += 1
          self.pingRoundTrips.append(Date().timeIntervalSince(sentAt) * 1000)
        }
      }
    }
  }

  /// The hub's tRPC socket sends its own text `PING` every 30 s and cuts a client that does not answer `PONG`: the
  /// probe answers, or a 60 s hold would end at about 40 s for a reason that has nothing to do with watchOS.
  private func receiveLoop(_ task: URLSessionWebSocketTask) async {
    while !Task.isCancelled {
      do {
        let message = try await task.receive()
        locked { frames += 1 }
        if case .string(let text) = message, text == "PING" {
          locked { serverPings += 1 }
          try await task.send(.string("PONG"))
        }
      } catch {
        return
      }
    }
  }

  func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
    locked {
      openedAt = Date()
      upgradeStatus = (webSocketTask.response as? HTTPURLResponse)?.statusCode
    }
  }

  func urlSession(
    _ session: URLSession, webSocketTask: URLSessionWebSocketTask, didCloseWith closeCode: URLSessionWebSocketTask.CloseCode,
    reason: Data?
  ) {
    locked {
      closedAt = Date()
      self.closeCode = closeCode.rawValue
    }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    locked {
      if let status = (task.response as? HTTPURLResponse)?.statusCode { upgradeStatus = status }
      if let error, closedAt == nil, (error as NSError).code != NSURLErrorCancelled { failure = ProbeText.describe(error) }
    }
  }
}
