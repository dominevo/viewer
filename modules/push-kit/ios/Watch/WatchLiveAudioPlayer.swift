import AVFoundation
import Foundation
import os

/// Plays the hub's live audio playlist through `AVAudioEngine`: the segments are fetched here (the URL is public, the
/// credential is in its path), decoded to PCM (`WatchAudioStream.decode`) and queued on a player node, which comes out of
/// the built-in speaker (`AVPlayer` on watchOS routes network audio to Bluetooth only). Starts near the live edge; past
/// the queue bound the oldest audio is flushed so the delay stays bounded (`WatchAudioFeed`). Logs carry the device id;
/// never the URL.
///
/// Two locks, never nested: `engineLock` guards `stopped`, the engine, the node and `connected` (so `stop()` cannot
/// interleave with `enqueue`); `feedLock` guards the counters and the feed, and is the only one the audio thread's
/// completion handlers take.
final class WatchLiveAudioPlayer: @unchecked Sendable {
  private let log = Logger(subsystem: "watchprobe", category: "listen")
  private let deviceId: Int
  private let playlist: URL
  private let onFailure: @Sendable (String) -> Void
  private let engine = AVAudioEngine()
  private let node = AVAudioPlayerNode()
  private let session: URLSession
  private let engineLock = NSLock()
  private let feedLock = NSLock()
  private var task: Task<Void, Never>?
  private var connected: AVAudioFormat?
  private var feed = WatchAudioFeed()
  private var received = (segments: 0, bytes: 0, frames: 0)

  private static let retryNs: UInt64 = 1_000_000_000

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

  /// What arrived and decoded so far; the audio debug page shows it.
  var counters: (segments: Int, bytes: Int, frames: Int) { feedLock.withLock { received } }

  var isPlaying: Bool { engineLock.withLock { !feedLock.withLock { feed.stopped } && node.isPlaying && engine.isRunning } }

  var isStopped: Bool { feedLock.withLock { feed.stopped } }

  func start(onReady: @escaping @Sendable (_ segments: Int) -> Void) {
    task = Task { [weak self] in await self?.run(onReady: onReady) }
  }

  func stop() {
    engineLock.withLock {
      feedLock.withLock { feed.stop() }
      node.stop()
      if engine.isRunning { engine.stop() }
    }
    task?.cancel()
    task = nil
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

  private enum Step {
    case ok(waitMs: Int)
    case idle
    case gone(Int)
    case failed(String)
  }

  private func run(onReady: @Sendable (Int) -> Void) async {
    let base = playlist.deletingLastPathComponent()
    var clock = WatchAudioFailureClock()
    var announced = false
    while !Task.isCancelled, !isStopped {
      var pause: UInt64 = 500_000_000
      switch await step(base: base, announced: &announced, onReady: onReady) {
      case .ok(let waitMs):
        clock.succeeded()
        pause = UInt64(max(waitMs, 250)) * 1_000_000
      case .idle:
        clock.succeeded()
      case .gone(let status):
        if !isStopped { onFailure("playlist gone \(status)") }
        return
      case .failed(let reason):
        if isStopped { return }
        log.notice("device \(self.deviceId, privacy: .public) listen fetch failed: \(reason, privacy: .public)")
        if clock.failed(at: Date()) {
          onFailure("unreachable \(reason)")
          return
        }
        pause = Self.retryNs
      }
      try? await Task.sleep(nanoseconds: pause)
    }
  }

  private func step(base: URL, announced: inout Bool, onReady: @Sendable (Int) -> Void) async -> Step {
    switch await fetch(playlist) {
    case .gone(let status): return .gone(status)
    case .retry(let reason): return .failed("playlist \(reason)")
    case .data(let data):
      guard !isStopped else { return .idle }
      guard let text = String(data: data, encoding: .utf8), let refs = WatchAudioStream.parsePlaylist(text) else {
        return .failed("playlist unreadable")
      }
      guard !refs.isEmpty else { return .idle }
      let plan = feedLock.withLock { feed.plan(refs) }
      if plan.reset {
        log.notice("device \(self.deviceId, privacy: .public) listen playlist sequence went back: restarting at the edge")
      }
      for ref in plan.fresh {
        if Task.isCancelled || isStopped { return .idle }
        switch await fetch(base.appendingPathComponent(ref.name)) {
        case .gone(let status):
          // The window moved past it (or the session ended): skip it, the playlist tells which.
          log.notice("device \(self.deviceId, privacy: .public) listen segment \(ref.seq, privacy: .public) gone \(status, privacy: .public)")
          feedLock.withLock { feed.consumed(ref.seq) }
        case .retry(let reason): return .failed("segment \(reason)")
        case .data(let segment):
          if isStopped { return .idle }
          feedLock.withLock { feed.consumed(ref.seq) }
          do {
            let buffer = try WatchAudioStream.decode(segment)
            feedLock.withLock {
              received = (received.segments + 1, received.bytes + segment.count, received.frames + Int(buffer.frameLength))
            }
            if enqueue(buffer, durationMs: ref.durationMs), !announced {
              announced = true
              onReady(refs.count)
            }
          } catch {
            log.error("device \(self.deviceId, privacy: .public) listen decode failed seq \(ref.seq, privacy: .public): \(String(describing: error), privacy: .public)")
          }
        }
      }
      let waitMs = plan.fresh.count > 1 ? 250 : (refs.last?.durationMs ?? 1000) / 2
      return .ok(waitMs: waitMs)
    }
  }

  /// True when the buffer was queued. The engine is connected and started with the first buffer's own format. Does
  /// nothing once `stop()` ran.
  private func enqueue(_ buffer: AVAudioPCMBuffer, durationMs: Int) -> Bool {
    engineLock.lock()
    defer { engineLock.unlock() }
    guard !isStopped else { return false }
    if connected != buffer.format {
      if engine.isRunning { engine.stop() }
      node.stop()
      engine.connect(node, to: engine.mainMixerNode, format: buffer.format)
      connected = buffer.format
      feedLock.withLock { feed.flush() }
    }
    if !engine.isRunning {
      do {
        try engine.start()
      } catch {
        feedLock.withLock { feed.stop() }
        let reason = "engine \(String(describing: error))"
        DispatchQueue.global().async { [onFailure] in onFailure(reason) }
        return false
      }
    }
    guard let (admission, generation) = feedLock.withLock({ feed.admit(durationMs: durationMs) }) else { return false }
    if admission == .flushThenQueue {
      // Over the bound: what is queued is the oldest audio. The node drops it, the new segment plays now.
      node.stop()
      log.notice("device \(self.deviceId, privacy: .public) listen queue over the bound: flushed to the edge")
    }
    node.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { [weak self] _ in
      self?.feedLock.withLock { self?.feed.played(durationMs: durationMs, generation: generation) }
    }
    if !node.isPlaying { node.play() }
    return true
  }
}
