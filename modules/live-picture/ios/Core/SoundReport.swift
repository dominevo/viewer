import Foundation

/// What came of a wish to hear the camera: said once when the first sound is due to be heard, and before that once
/// when none was for `dueMs`.
public struct SoundReport: Equatable, Sendable {
  public enum Word: Equatable, Sendable {
    case heard
    /// The hub sent no frame.
    case noFrames
    /// Frames came and each was over, or too short before its moment to be played.
    case late
    /// Of the renderer, with the system's number for it.
    case rendererFailed(Int)
    /// The timeline of the view stands: another app, or a call, has the phone's sound.
    case timelineStopped
  }

  public var word: Word
  /// Since sound was wanted.
  public var afterMs: Int
  public var frames: Int
  public var late: Int
  /// The most a frame was late, against the moment by which the renderer needs it.
  public var lateByMs: Int
  /// Frames the renderer did not take because it was not ready for more: the owner's count, since its last report.
  public var refused = 0

  public init(word: Word, afterMs: Int, frames: Int, late: Int, lateByMs: Int) {
    self.word = word
    self.afterMs = afterMs
    self.frames = frames
    self.late = late
    self.lateByMs = lateByMs
  }
}

/// Counts the frames from an unmute to the first one that is heard. It holds no clock.
struct SoundTally: Sendable {
  static let dueMs = 1000
  /// A frame that comes shorter than this before its moment is taken by the renderer and not played.
  static let playedLeadMs = 100

  private let askedAtMs: Int
  private var frames = 0
  private var late = 0
  private var lateByMs = 0
  private var heardAtMs: Int?
  private var isDueSaid = false
  private(set) var isOver = false

  init(askedAtMs: Int) { self.askedAtMs = askedAtMs }

  var nextMs: Int? { isOver ? nil : heardAtMs ?? (isDueSaid ? nil : askedAtMs + Self.dueMs) }

  mutating func came(leadMs: Int, now: Int) {
    guard !isOver else { return }
    frames += 1
    if leadMs >= Self.playedLeadMs { heardAtMs = heardAtMs ?? now + leadMs } else {
      late += 1
      lateByMs = max(lateByMs, Self.playedLeadMs - leadMs)
    }
  }

  /// What was placed was taken away before its moment.
  mutating func flushed(now: Int) { if let at = heardAtMs, at > now { heardAtMs = nil } }

  mutating func tick(now: Int) -> SoundReport? {
    guard let nextMs, now >= nextMs else { return nil }
    if let heardAtMs {
      isOver = true
      return report(.heard, heardAtMs)
    }
    isDueSaid = true
    return report(frames == 0 ? .noFrames : .late, now)
  }

  private func report(_ word: SoundReport.Word, _ atMs: Int) -> SoundReport {
    SoundReport(word: word, afterMs: atMs - askedAtMs, frames: frames, late: late, lateByMs: lateByMs)
  }
}
