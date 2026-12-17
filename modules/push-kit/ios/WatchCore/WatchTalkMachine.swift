import Foundation

/// Why a talk attempt ended without the user's tap.
public enum WatchTalkFailure: Equatable {
  /// No hub address answered, or too many chunks in a row were lost.
  case unreachable
  /// The watch holds no credential (or the hub revoked it).
  case unpaired
  /// The hub refused with something a retry does not fix (bad request, source unavailable, session lost twice).
  case rejected
  /// The audio session was taken away (a call, an alarm), the route changed or the engine would not start.
  case audio
}

public enum WatchTalkPhase: Equatable {
  case idle
  /// The session POST is in flight.
  case opening
  /// The microphone is live. The countdown runs from `startedAtMs`.
  case talking(sid: String, startedAtMs: Double)
  /// The mic is off; the last chunks are draining, then the session is closed.
  case stopping
  /// The hub said no: another talker (`busy`), or no intercom (`unsupported`).
  case refused(WatchTalkWire.Reason, retryAfterS: Int?)
  case failed(WatchTalkFailure)
}

/// What the answer to a chunk POST was, reduced to what the machine decides on.
public enum WatchTalkChunkOutcome: Equatable {
  case accepted
  /// 410: the session is gone.
  case sessionGone
  /// The hub refused for good (400, 404, 503, ...).
  case rejected
  case unpaired
  /// No answer: this chunk is lost, the next may still land.
  case lost
}

/// What the session POST answered.
public enum WatchTalkOpenOutcome: Equatable {
  case opened(WatchTalkWire.Session)
  case refused(WatchTalkWire.Refusal)
  case unpaired
  case unreachable
}

/// The side effects a transition asks the watch layer to perform.
public enum WatchTalkEffect: Equatable {
  case openSession
  case startCapture
  case stopCapture
  case send(seq: Int, body: Data)
  case closeSession(sid: String)
}

/// Push-to-talk, tap to start and tap to stop: every transition of one talk attempt, so the view model only performs
/// the effects. idle -> opening -> talking -> stopping -> idle, or refused / failed.
///
/// - Chunks leave with `seq` counting from 0, at most `WatchTalkWire.maxInFlight` at a time; the sequence number is
///   given when a chunk LEAVES, so a chunk dropped from a full queue never leaves a gap.
/// - The talk stops itself at the hub's 60 s (or the shorter `maxMs` it named).
/// - A 410 reopens the session once per attempt; a second one is a failure.
public struct WatchTalkMachine: Equatable {
  public static let maxQueued = 8
  /// Consecutive lost chunks (no answer at all) before the attempt is given up.
  public static let maxConsecutiveLost = 4
  /// How long the drain after a stop may take before the session is closed anyway.
  public static let drainLimitMs: Double = 2_000

  public private(set) var phase: WatchTalkPhase = .idle
  private var chunker = WatchTalkChunker()
  private var queue: [Data] = []
  private var inFlight: Set<Int> = []
  private var nextSeq = 0
  private var reopened = false
  private var lost = 0
  private var sid: String?
  private var startedAtMs: Double = 0
  private var limitMs: Int = WatchTalkWire.maxTalkMs
  private var stoppingSinceMs: Double = 0
  /// A busy refusal's `retryAfterS`: no new attempt before this instant.
  private var blockedUntilMs: Double?

  public init() {}

  /// Whole seconds a busy refusal still asks the watch to wait; nil when nothing blocks a new attempt.
  public func retryRemainingSeconds(nowMs: Double) -> Int? {
    guard case .refused = phase, let until = blockedUntilMs, until > nowMs else { return nil }
    return Int(((until - nowMs) / 1000).rounded(.up))
  }

  /// Seconds left of the talk, rounded up; nil when not talking.
  public func remainingSeconds(nowMs: Double) -> Int? {
    guard case .talking = phase else { return nil }
    return max(Int(((startedAtMs + Double(limitMs) - nowMs) / 1000).rounded(.up)), 0)
  }

  /// The session the next chunk belongs to.
  public var currentSid: String? { sid }

  /// The button is a toggle; it is dead while a session is opening or draining.
  public var buttonEnabled: Bool {
    switch phase {
    case .opening, .stopping: return false
    default: return true
    }
  }

  public mutating func tap(nowMs: Double) -> [WatchTalkEffect] {
    switch phase {
    case .idle, .refused, .failed:
      guard retryRemainingSeconds(nowMs: nowMs) == nil else { return [] }
      reset()
      phase = .opening
      return [.openSession]
    case .talking:
      return stop(nowMs: nowMs)
    case .opening, .stopping:
      return []
    }
  }

  public mutating func opened(_ outcome: WatchTalkOpenOutcome, nowMs: Double) -> [WatchTalkEffect] {
    guard phase == .opening else {
      // The attempt was ended while the POST was in flight: a session that opened late is closed at once.
      if case .opened(let session) = outcome, phase == .idle { return [.closeSession(sid: session.sid)] }
      return []
    }
    switch outcome {
    case .opened(let session):
      let isReopen = sid != nil
      sid = session.sid
      limitMs = min(session.maxMs, WatchTalkWire.maxTalkMs)
      nextSeq = 0
      inFlight = []
      if !isReopen { startedAtMs = nowMs }
      phase = .talking(sid: session.sid, startedAtMs: startedAtMs)
      return (isReopen ? [] : [.startCapture]) + pump()
    case .refused(let refusal):
      blockedUntilMs = refusal.reason == .busy ? refusal.retryAfterS.map { nowMs + Double($0) * 1000 } : nil
      return end(.refused(refusal.reason, retryAfterS: refusal.retryAfterS))
    case .unpaired: return end(.failed(.unpaired))
    case .unreachable: return end(.failed(.unreachable))
    }
  }

  /// Microphone bytes (µ-law, any length).
  public mutating func audio(_ bytes: [UInt8]) -> [WatchTalkEffect] {
    switch phase {
    case .talking, .opening:
      for chunk in chunker.append(bytes) { enqueue(chunk) }
      return phase == .opening ? [] : pump()
    default:
      return []
    }
  }

  public mutating func chunkAnswered(seq: Int, _ outcome: WatchTalkChunkOutcome, nowMs: Double) -> [WatchTalkEffect] {
    guard inFlight.remove(seq) != nil else { return [] }
    switch outcome {
    case .accepted:
      lost = 0
    case .lost:
      lost += 1
      if lost >= Self.maxConsecutiveLost { return end(.failed(.unreachable), closing: sid) }
    case .sessionGone:
      guard phase != .stopping else { break }
      guard !reopened else { return end(.failed(.rejected), closing: sid) }
      reopened = true
      inFlight = []
      phase = .opening
      return [.openSession]
    case .rejected: return end(.failed(.rejected), closing: sid)
    case .unpaired: return end(.failed(.unpaired), closing: sid)
    }
    return phase == .stopping ? finishIfDrained() : pump()
  }

  /// Called about once a second while talking or stopping.
  public mutating func tick(nowMs: Double) -> [WatchTalkEffect] {
    switch phase {
    case .talking:
      return nowMs - startedAtMs >= Double(limitMs) ? stop(nowMs: nowMs) : []
    case .stopping:
      guard nowMs - stoppingSinceMs >= Self.drainLimitMs, let sid else { return [] }
      return end(.idle, closing: sid)
    default:
      return []
    }
  }

  /// The scene left, the mic was refused or the audio session failed: the attempt is over and the session closed.
  public mutating func abort(_ failure: WatchTalkFailure?) -> [WatchTalkEffect] {
    guard phase != .idle else { return [] }
    return end(failure.map(WatchTalkPhase.failed) ?? .idle, closing: sid)
  }

  // MARK: Internals

  private mutating func reset() {
    chunker = WatchTalkChunker()
    queue = []
    inFlight = []
    nextSeq = 0
    reopened = false
    lost = 0
    sid = nil
    limitMs = WatchTalkWire.maxTalkMs
    blockedUntilMs = nil
  }

  private mutating func enqueue(_ chunk: Data) {
    queue.append(chunk)
    if queue.count > Self.maxQueued { queue.removeFirst(queue.count - Self.maxQueued) }
  }

  private mutating func pump() -> [WatchTalkEffect] { sendable() }

  private mutating func sendable() -> [WatchTalkEffect] {
    var effects: [WatchTalkEffect] = []
    while inFlight.count < WatchTalkWire.maxInFlight, !queue.isEmpty {
      let seq = nextSeq
      nextSeq += 1
      inFlight.insert(seq)
      effects.append(.send(seq: seq, body: queue.removeFirst()))
    }
    return effects
  }

  private mutating func stop(nowMs: Double) -> [WatchTalkEffect] {
    if let tail = chunker.flush() { enqueue(tail) }
    phase = .stopping
    stoppingSinceMs = nowMs
    let sends = sendable()
    return [.stopCapture] + sends + finishIfDrained()
  }

  private mutating func finishIfDrained() -> [WatchTalkEffect] {
    guard phase == .stopping, queue.isEmpty, inFlight.isEmpty, let sid else { return [] }
    return end(.idle, closing: sid)
  }

  /// Ends the attempt in `next`; the mic is stopped and the session closed if there is one.
  private mutating func end(_ next: WatchTalkPhase, closing: String? = nil) -> [WatchTalkEffect] {
    let wasCapturing: Bool
    switch phase {
    case .talking: wasCapturing = true
    case .opening: wasCapturing = reopened
    default: wasCapturing = false
    }
    phase = next
    queue = []
    inFlight = []
    _ = chunker.flush()
    defer { sid = nil }
    return (wasCapturing ? [.stopCapture] : []) + (closing.map { [.closeSession(sid: $0)] } ?? [])
  }
}

/// The talk button's words, en and it, like the rest of the watch (no catalog in this target).
public enum WatchTalkText {
  public enum Label: Equatable {
    case talk, stop, opening, busy, unavailable, micDenied, pairWatch, tooLong, audioLost
    case remaining(Int)
    /// Busy, and the hub asks to wait this many seconds.
    case busyRetry(Int)
  }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    let italian = preferredLanguages.first.map { $0.lowercased().hasPrefix("it") } ?? false
    switch (label, italian) {
    case (.talk, true): return "Parla"
    case (.talk, false): return "Talk"
    case (.stop, true): return "Stop"
    case (.stop, false): return "Stop"
    case (.opening, true): return "Connessione"
    case (.opening, false): return "Connecting"
    case (.busy, true): return "Qualcun altro sta parlando"
    case (.busy, false): return "Someone else is talking"
    case (.unavailable, true): return "Voce non disponibile"
    case (.unavailable, false): return "Talk unavailable"
    case (.micDenied, true): return "Consenti il microfono nelle impostazioni"
    case (.micDenied, false): return "Allow the microphone in Settings"
    case (.pairWatch, true): return "Abbina l'orologio dall'app su iPhone"
    case (.pairWatch, false): return "Pair this watch in the iPhone app"
    case (.tooLong, true): return "Limite di 60 s raggiunto"
    case (.tooLong, false): return "60 s limit reached"
    case (.audioLost, true): return "Audio interrotto"
    case (.audioLost, false): return "Audio interrupted"
    case (.busyRetry(let seconds), true): return "Qualcun altro sta parlando · riprova tra \(seconds) s"
    case (.busyRetry(let seconds), false): return "Someone else is talking · retry in \(seconds) s"
    case (.remaining(let seconds), _): return "\(WatchTalkText.text(.stop, preferredLanguages: preferredLanguages)) · \(seconds) s"
    }
  }

  /// The line under the button for a phase, or nil when it needs none.
  public static func notice(
    for phase: WatchTalkPhase, retryIn: Int? = nil, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String? {
    switch phase {
    case .idle, .opening, .talking, .stopping: return nil
    case .refused(let reason, _):
      guard reason == .busy else { return text(.unavailable, preferredLanguages: preferredLanguages) }
      return retryIn.map { text(.busyRetry($0), preferredLanguages: preferredLanguages) }
        ?? text(.busy, preferredLanguages: preferredLanguages)
    case .failed(let failure):
      switch failure {
      case .unpaired: return text(.pairWatch, preferredLanguages: preferredLanguages)
      case .audio: return text(.audioLost, preferredLanguages: preferredLanguages)
      default: return text(.unavailable, preferredLanguages: preferredLanguages)
      }
    }
  }

  /// A camera without an intercom has no talk button at all.
  public static func offersTalk(_ phase: WatchTalkPhase) -> Bool {
    if case .refused(.unsupported, _) = phase { return false }
    return true
  }
}
