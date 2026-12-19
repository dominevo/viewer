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

  public func verdict(atMs now: Int) -> Verdict {
    if now - startedAtMs >= WalkieLimits.maxMs { return .max }
    let quiet = now - (lastFrameAtMs ?? startedAtMs)
    let allowed = lastFrameAtMs == nil ? WalkieLimits.attachMs : WalkieLimits.idleMs
    return quiet >= allowed ? .idle : .live
  }
}
