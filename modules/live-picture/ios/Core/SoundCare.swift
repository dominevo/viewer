import Foundation

/// Keeps the sound of a view from stopping its pictures. The sound renderer is on the timeline of the pictures, and
/// the system stops a timeline whose sound it cannot play: in a call, under an alarm, while a renderer starts. So the
/// first renderer of an unmute is made on the timeline and given time to start, and after any trouble the next one is
/// tried aside, on a timeline of its own that nothing waits for. Only one that is seen to run there is followed by one
/// on the timeline again. It holds no clock: it is given `now`, of this device and not of the timeline, in ms.
public struct SoundCare: Sendable {
  public enum Place: Equatable, Sendable {
    case timeline
    case aside
  }

  public enum Step: Equatable, Sendable {
    case none
    /// Take the renderer off where it is. If that is the timeline, the timeline goes on without it.
    case drop
    /// The one aside runs: take it off, and the next frame makes one on the timeline.
    case join
  }

  /// A timeline that stands for so long goes on without its sound.
  static let standsMaxMs = 700
  /// A renderer that is new may take longer until its sound goes: 600 ms on a simulator, and a headset more. Given up
  /// too early it would never be heard.
  static let startsMaxMs = 2000
  /// After trouble the next one is tried after so long, and after each further trouble after twice as long.
  static let againMinMs = 1000
  static let againMaxMs = 8000
  /// A renderer that is on the timeline for so long is well: the next trouble is a first one again.
  static let wellMs = 3000
  /// One that is tried aside and runs for so long can be heard.
  static let provenMs = 300

  /// Why the sound is not on the timeline although it is wanted. `nil`: nothing known speaks against it.
  public private(set) var trouble: SoundReport.Word?
  /// Where the renderer is, `nil` with none.
  public private(set) var place: Place?
  private var isHeld = false
  private var isProven = false
  private var madeAtMs = 0
  private var stoodSinceMs: Int?
  private var ranSinceMs: Int?
  private var againAtMs = 0
  private var againMs = SoundCare.againMinMs

  public init() {}

  /// Where the renderer for a frame that came now is to be made. `nil`: there is one, or it is not time to try again.
  public func makes(now: Int) -> Place? {
    guard place == nil else { return nil }
    guard !isProven, trouble != nil || isHeld else { return .timeline }
    return now >= againAtMs ? .aside : nil
  }

  public mutating func made(_ place: Place, now: Int) {
    self.place = place
    madeAtMs = now
    stoodSinceMs = nil
    ranSinceMs = nil
    if place == .timeline { trouble = nil }
  }

  /// The system's own word that something else has the sound now (a call, an alarm, an assistant), or that it is over.
  /// At its beginning the sound leaves the timeline at once, so the picture does not stand; at its end it is tried at once.
  public mutating func held(_ isOn: Bool, now: Int) -> Step {
    isHeld = isOn
    againAtMs = now
    againMs = Self.againMinMs
    guard isOn, place == .timeline else { return .none }
    return drop(.timelineStopped, now)
  }

  /// Asked on every tick and with everything that comes. `failed`: the renderer's own word, with the system's number.
  /// `stands`: the timeline the renderer is on does not run although it was told to.
  public mutating func look(failed: Int?, stands: Bool, now: Int) -> Step {
    guard let place else { return .none }
    if let failed { return drop(.rendererFailed(failed), now) }
    guard !stands else {
      ranSinceMs = nil
      let since = stoodSinceMs ?? now
      stoodSinceMs = since
      // Aside nothing waits for it. On the timeline only the first one of an unmute is given long: the others were seen to run.
      let isStarting = place == .aside || (!isProven && now - madeAtMs < Self.wellMs)
      return now - since >= (isStarting ? Self.startsMaxMs : Self.standsMaxMs) ? drop(.timelineStopped, now) : .none
    }
    stoodSinceMs = nil
    let since = ranSinceMs ?? now
    ranSinceMs = since
    switch place {
    case .aside:
      guard now - since >= Self.provenMs else { return .none }
      self.place = nil
      isProven = true
      return .join
    case .timeline:
      if now - madeAtMs >= Self.wellMs {
        againMs = Self.againMinMs
        isProven = false
      }
      return .none
    }
  }

  /// Nobody listens any more. What the system said of the sound stays true.
  public mutating func clear() {
    let held = isHeld
    self = SoundCare()
    isHeld = held
  }

  private mutating func drop(_ why: SoundReport.Word, _ now: Int) -> Step {
    place = nil
    isProven = false
    stoodSinceMs = nil
    trouble = why
    againAtMs = now + againMs
    againMs = min(Self.againMaxMs, againMs * 2)
    return .drop
  }
}
