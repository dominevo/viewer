import Foundation

/// The pure state of the live audio pump: which playlist segments are new, and how much is queued for the speaker.
public struct WatchAudioFeed: Equatable {
  public let startSegments: Int
  public let maxQueuedMs: Int
  public private(set) var lastSeq: Int?
  public private(set) var queuedMs = 0
  /// Bumped on every flush; a played-back report from an older generation no longer counts.
  public private(set) var generation = 0

  public init(startSegments: Int = 2, maxQueuedMs: Int = 6_000) {
    self.startSegments = startSegments
    self.maxQueuedMs = maxQueuedMs
  }

  public struct Plan: Equatable {
    public let fresh: [WatchAudioSegmentRef]
    /// The playlist's sequence went backwards (the hub restarted its encoder): the pump started again from the edge.
    public let reset: Bool
  }

  /// The segments to fetch now, oldest first. The first call (and a reset) starts at the newest `startSegments`.
  public mutating func plan(_ refs: [WatchAudioSegmentRef]) -> Plan {
    var reset = false
    if let last = lastSeq, let newest = refs.last, newest.seq < last {
      lastSeq = nil
      reset = true
    }
    if let last = lastSeq { return Plan(fresh: refs.filter { $0.seq > last }, reset: reset) }
    return Plan(fresh: Array(refs.suffix(startSegments)), reset: reset)
  }

  public mutating func consumed(_ seq: Int) { lastSeq = seq }

  /// The player was stopped: nothing is admitted from now on, whichever fetch is still in flight.
  public private(set) var stopped = false

  public mutating func stop() {
    stopped = true
    flush()
  }

  public enum Admission: Equatable {
    case queue
    /// Past the bound: everything queued is the oldest audio, so it is dropped and the new segment plays at once.
    case flushThenQueue
  }

  /// Decides and accounts for one decoded segment of `durationMs`. Returns what to do and the generation to report back.
  public mutating func admit(durationMs: Int) -> (Admission, generation: Int)? {
    guard !stopped else { return nil }
    var admission = Admission.queue
    if queuedMs + durationMs > maxQueuedMs, queuedMs > 0 {
      flush()
      admission = .flushThenQueue
    }
    queuedMs += durationMs
    return (admission, generation)
  }

  /// A queued buffer finished playing. Ignored when it belongs to a flushed generation.
  public mutating func played(durationMs: Int, generation: Int) {
    guard generation == self.generation else { return }
    queuedMs = max(0, queuedMs - durationMs)
  }

  /// The player node was stopped or reconnected: nothing queued survives.
  public mutating func flush() {
    queuedMs = 0
    generation += 1
  }
}

/// The give-up clock of a pump that keeps failing: continuous failure for `limit` seconds ends it.
public struct WatchAudioFailureClock: Equatable {
  public let limit: TimeInterval
  private var since: Date?

  public init(limit: TimeInterval = 15) { self.limit = limit }

  public mutating func succeeded() { since = nil }

  /// True when this failure makes the continuous failure at least `limit` long.
  public mutating func failed(at now: Date) -> Bool {
    let start = since ?? now
    since = start
    return now.timeIntervalSince(start) >= limit
  }
}
