import Foundation

/// The hub's timing rule for one session, kept on the device as a safety net for a hub that went away without saying
/// `ended`: the first frame has `attachMs` to arrive (the wake and the connect take time), after it no frame for
/// `idleMs` is silence, and nothing lasts past `maxMs`. Pure: the caller supplies the clock (milliseconds).
public struct WalkieSilenceRule: Equatable {
  public enum Verdict: Equatable {
    case live
    case idle
    case max
  }

  public let startedAtMs: Int
  public private(set) var lastFrameAtMs: Int?

  public init(startedAtMs: Int) { self.startedAtMs = startedAtMs }

  public mutating func frame(atMs now: Int) { lastFrameAtMs = now }

  /// The speaker ended and the queued tail is draining: silence is expected, so the rule stops judging.
  public private(set) var isFinished = false
  public mutating func finish() { isFinished = true }

  public func verdict(atMs now: Int) -> Verdict {
    if isFinished { return .live }
    if now - startedAtMs >= WalkieLimits.maxMs { return .max }
    let quiet = now - (lastFrameAtMs ?? startedAtMs)
    let allowed = lastFrameAtMs == nil ? WalkieLimits.attachMs : WalkieLimits.idleMs
    return quiet >= allowed ? .idle : .live
  }
}

/// Lets a send side report its FIRST failure only: the microphone keeps handing frames to a refused socket, and each
/// would otherwise fire the failure callback (about fifty a second) until the floor stopped the capture.
public struct WalkieFailureLatch: Equatable {
  public private(set) var tripped = false

  public init() {}

  /// True once, for the first failure; false for every later one until `reset()`.
  public mutating func trip() -> Bool {
    defer { tripped = true }
    return !tripped
  }

  public mutating func reset() { tripped = false }
}
