import AVFoundation
import Foundation
import os

/// Plays the hub's live audio playlist through `AVAudioEngine`: the segments are fetched here (the URL is public, the
/// credential is in its path), decoded to PCM (`WatchAudioStream.decode`) and queued on a player node, which comes out of
/// the built-in speaker (`AVPlayer` on watchOS routes network audio to Bluetooth only). Starts near the live edge and
/// drops what would queue past `maxQueuedMs`, so the delay stays bounded. Logs carry the device id; never the URL.
final class WatchLiveAudioPlayer: @unchecked Sendable {
  private let log = Logger(subsystem: "watchprobe", category: "listen")
  private let deviceId: Int
  private let playlist: URL
  private let onFailure: @Sendable (String) -> Void
  private let engine = AVAudioEngine()
  private let node = AVAudioPlayerNode()
  private let session: URLSession
  private let lock = NSLock()
  private var queuedMs = 0
  private var task: Task<Void, Never>?
  private var connected: AVAudioFormat?
  private var received = (segments: 0, bytes: 0, frames: 0)

  /// What arrived and decoded so far; the audio debug page shows it.
  var counters: (segments: Int, bytes: Int, frames: Int) {
    lock.lock()
    defer { lock.unlock() }
    return received
  }

  var isPlaying: Bool { node.isPlaying && engine.isRunning }

  /// Segments to start from (the live edge): the newest two.
  private static let startSegments = 2
  private static let maxQueuedMs = 6_000
  private static let retryNs: UInt64 = 1_000_000_000
  /// Continuous failure that ends listening.
  private static let giveUpAfter: TimeInterval = 15

  init(deviceId: Int, playlist: URL, onFailure: @escaping @Sendable (String) -> Void) {
    self.deviceId = deviceId
    self.playlist = playlist
    self.onFailure = onFailure
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = 8
    configuration.waitsForConnectivity = false
    session = URLSession(configuration: configuration)
    engine.attach(node)
  }

  func start(onReady: @escaping @Sendable (_ segments: Int) -> Void) {
    task = Task { [weak self] in await self?.run(onReady: onReady) }
  }

  func stop() {
    task?.cancel()
    task = nil
    node.stop()
    if engine.isRunning { engine.stop() }
    session.invalidateAndCancel()
  }

  private enum Fetch {
    case data(Data)
    case gone(Int)
    case retry(String)
  }

  private func fetch(_ url: URL) async -> Fetch {
    do {
      let (data, response) = try await session.data(from: url)
      guard let http = response as? HTTPURLResponse else { return .retry("no http response") }
      switch http.statusCode {
      case 200: return .data(data)
      case 404, 410: return .gone(http.statusCode)
      default: return .retry("status \(http.statusCode)")
      }
    } catch {
      return .retry((error as NSError).domain + " \((error as NSError).code)")
    }
  }

  private func run(onReady: @Sendable (Int) -> Void) async {
    let base = playlist.deletingLastPathComponent()
    var lastSeq: Int?
    var failingSince: Date?
    var announced = false
    while !Task.isCancelled {
      var pause: UInt64 = 500_000_000
      let outcome = await step(base: base, lastSeq: &lastSeq, announced: &announced, onReady: onReady)
      switch outcome {
      case .ok(let waitMs):
        failingSince = nil
        pause = UInt64(max(waitMs, 250)) * 1_000_000
      case .idle:
        failingSince = nil
      case .gone(let status):
        report("playlist gone \(status)")
        return
      case .failed(let reason):
        let since = failingSince ?? Date()
        failingSince = since
        log.notice("device \(self.deviceId, privacy: .public) listen fetch failed: \(reason, privacy: .public)")
        if Date().timeIntervalSince(since) >= Self.giveUpAfter {
          report("unreachable \(reason)")
          return
        }
        pause = Self.retryNs
      }
      try? await Task.sleep(nanoseconds: pause)
    }
  }

  private enum Step {
    case ok(waitMs: Int)
    case idle
    case gone(Int)
    case failed(String)
  }

  private func step(
    base: URL, lastSeq: inout Int?, announced: inout Bool, onReady: @Sendable (Int) -> Void
  ) async -> Step {
    switch await fetch(playlist) {
    case .gone(let status): return .gone(status)
    case .retry(let reason): return .failed("playlist \(reason)")
    case .data(let data):
      guard let text = String(data: data, encoding: .utf8), let refs = WatchAudioStream.parsePlaylist(text) else {
        return .failed("playlist unreadable")
      }
      guard !refs.isEmpty else { return .idle }
      let fresh: [WatchAudioSegmentRef]
      if let last = lastSeq {
        fresh = refs.filter { $0.seq > last }
      } else {
        fresh = Array(refs.suffix(Self.startSegments))
      }
      var waitMs = refs.last?.durationMs ?? 1000
      for ref in fresh {
        if Task.isCancelled { return .idle }
        switch await fetch(base.appendingPathComponent(ref.name)) {
        case .gone(let status):
          // The window moved past it (or the session ended): skip it, the playlist tells which.
          log.notice("device \(self.deviceId, privacy: .public) listen segment \(ref.seq, privacy: .public) gone \(status, privacy: .public)")
          lastSeq = ref.seq
        case .retry(let reason): return .failed("segment \(reason)")
        case .data(let segment):
          lastSeq = ref.seq
          do {
            let buffer = try WatchAudioStream.decode(segment)
            lock.withLock { received = (received.segments + 1, received.bytes + segment.count, received.frames + Int(buffer.frameLength)) }
            if enqueue(buffer, durationMs: ref.durationMs), !announced {
              announced = true
              onReady(refs.count)
            }
          } catch {
            log.error("device \(self.deviceId, privacy: .public) listen decode failed seq \(ref.seq, privacy: .public): \(String(describing: error), privacy: .public)")
          }
        }
      }
      if fresh.count > 1 { waitMs = 250 }
      return .ok(waitMs: waitMs / 2)
    }
  }

  /// True when the buffer was queued. The engine is connected and started with the first buffer's own format.
  private func enqueue(_ buffer: AVAudioPCMBuffer, durationMs: Int) -> Bool {
    lock.lock()
    let queued = queuedMs
    lock.unlock()
    guard queued + durationMs <= Self.maxQueuedMs else {
      log.notice("device \(self.deviceId, privacy: .public) listen dropped a segment: queue \(queued, privacy: .public) ms")
      return false
    }
    if connected != buffer.format {
      if engine.isRunning { engine.stop() }
      engine.connect(node, to: engine.mainMixerNode, format: buffer.format)
      connected = buffer.format
    }
    if !engine.isRunning {
      do {
        try engine.start()
      } catch {
        report("engine \(String(describing: error))")
        return false
      }
    }
    lock.lock()
    queuedMs += durationMs
    lock.unlock()
    node.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { [weak self] _ in
      guard let self else { return }
      self.lock.lock()
      self.queuedMs = max(0, self.queuedMs - durationMs)
      self.lock.unlock()
    }
    if !node.isPlaying { node.play() }
    return true
  }

  private func report(_ reason: String) {
    onFailure(reason)
  }
}
