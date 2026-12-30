import Foundation

/// One frame of the visitor's sound, not decoded.
public struct SoundFrame: Equatable, Sendable {
  public let timeMs: Int
  /// Which source and which config it belongs to: a change of either is a new clock.
  public let run: Int
  public let epoch: Int
  public let isAfterJump: Bool
  public let payload: Data

  public init(timeMs: Int, run: Int, epoch: Int, isAfterJump: Bool, payload: Data) {
    self.timeMs = timeMs
    self.run = run
    self.epoch = epoch
    self.isAfterJump = isAfterJump
    self.payload = payload
  }
}

/// Evens out the way of the sound: a frame plays about 100 ms after it could have at the earliest. One that is late is
/// thrown away, and the clock moves when the way itself became longer or shorter. The carrier is ordered, so no frame
/// overtakes another.
public struct JitterBuffer: Sendable {
  public static let targetMs = 100
  /// More than this ahead is delay nobody needs: a stall ended, or the clock of the camera is fast.
  static let aheadMaxMs = 300
  /// Nothing but late frames for so long: the way is longer now.
  static let lateMaxMs = 200
  static let backMaxMs = 1000
  static let framesMax = 100

  private var waiting: [SoundFrame] = []
  /// Moment of playing minus time of the frame.
  private var offsetMs: Int?
  private var last: SoundFrame?
  private var lateSinceMs: Int?

  public init() {}

  public var depth: Int { waiting.count }
  /// When the next frame plays.
  public var nextAtMs: Int? {
    guard let first = waiting.first, let offsetMs else { return nil }
    return first.timeMs + offsetMs
  }

  /// `false`: this frame came too late and was thrown away. Waiting frames that a moved clock has passed are thrown
  /// away without a word: the answer is about this one alone.
  @discardableResult
  public mutating func arrived(_ frame: SoundFrame, now: Int) -> Bool {
    if isNewClock(frame) { clear() }
    last = frame
    let offset = offsetMs ?? now + Self.targetMs - frame.timeMs
    offsetMs = offset
    let aheadMs = frame.timeMs + offset - now
    if aheadMs < 0 {
      let since = lateSinceMs ?? now
      lateSinceMs = since
      guard now - since >= Self.lateMaxMs else { return false }
      moveClock(to: frame, now: now)
    } else if aheadMs > Self.aheadMaxMs {
      moveClock(to: frame, now: now)
    }
    lateSinceMs = nil
    waiting = Array((waiting + [frame]).suffix(Self.framesMax))
    return true
  }

  /// The frames whose moment has come, in order.
  public mutating func due(now: Int) -> [SoundFrame] {
    guard let offsetMs else { return [] }
    let count = waiting.prefix { $0.timeMs + offsetMs <= now }.count
    defer { waiting = Array(waiting.dropFirst(count)) }
    return Array(waiting.prefix(count))
  }

  public mutating func clear() { self = JitterBuffer() }

  private func isNewClock(_ frame: SoundFrame) -> Bool {
    guard let last else { return false }
    return frame.isAfterJump || frame.run != last.run || frame.epoch != last.epoch
      || frame.timeMs < last.timeMs - Self.backMaxMs
  }

  private mutating func moveClock(to frame: SoundFrame, now: Int) {
    let offset = now + Self.targetMs - frame.timeMs
    offsetMs = offset
    waiting = waiting.filter { $0.timeMs + offset >= now }
  }
}
