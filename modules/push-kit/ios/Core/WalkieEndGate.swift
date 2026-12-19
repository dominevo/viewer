import Foundation

/// Tells the host WHEN an end may be announced. A listen that the speaker ended is announced only once its queued
/// audio has played out: announcing earlier lets the host drop the audio session (or the system call) on the tail.
/// Every other end is announced at once.
public struct WalkieEndGate: Equatable {
  private var held: WalkieEnd?

  public init() {}

  /// The floor just entered `.ended(end)`; `playingTail` is true while a tail is still queued. Returns the end to
  /// announce now, or nil when it waits for `drained()`.
  public mutating func ended(_ end: WalkieEnd, playingTail: Bool) -> WalkieEnd? {
    guard playingTail, end == .remoteEnded else { return end }
    held = end
    return nil
  }

  /// The tail played out: the held end, once.
  public mutating func drained() -> WalkieEnd? {
    defer { held = nil }
    return held
  }

  /// Everything stops (abort, a new listen): a held end is never announced after that.
  public mutating func discard() { held = nil }
}
