import Foundation

/// How long the pictures must wait so that the sound is heard at all. A frame of sound reaches the phone later than the
/// picture of its moment (the camera and the hub code it in blocks), and the system's sound renderer plays nothing that
/// it is given in the last moment before it is due: it takes the frame, and is silent. So while there is sound the view
/// waits for both. It holds no clock: it is given `now` of the timeline.
public struct SoundLead: Sendable {
  /// What the renderer needs before a frame is due. Measured: under 100 ms some is not played, and under 50 ms nothing.
  public static let neededMs = 150
  static let marginMs = 30
  /// Short for so long, and not for one late burst: then the timeline moves.
  static let shortMaxMs = 250
  static let shortFramesMin = 3
  /// Nothing for so long is a line that stood: a packet lost twice holds everything behind it for 400 to 850 ms. What
  /// was on its way then comes at once, the oldest first, and everything moves later by what that one needs: nothing
  /// of it is lost, and the next such stand is not heard.
  static let stoodMs = 300
  /// Where that would be past `waitMaxMs` the old sound is left out, and for a moment nothing is read from it.
  static let catchUpMs = 250
  /// The most the pictures wait for the sound. Past it the sound is left out rather than the picture grown old.
  public static let waitMaxMs = 1200
  /// A lag is remembered for this, in parts of a fifth, so that the wait follows the worst of an uneven way.
  static let rememberMs = 10_000
  /// Older than this it is what a line that stood delivers, and says nothing of how long sound takes.
  static let ancientMs = 1000

  private var lags: [(part: Int, worstMs: Int)] = []
  private var shortSinceMs: Int?
  private var shortestMs = 0
  private var shortFrames = 0
  private var cameAtMs: Int?
  private var readsFromMs = Int.min

  public init() {}

  /// How long the pictures should wait, or 0 with no sound heard yet.
  public var waitMs: Int {
    guard let worst = lags.map(\.worstMs).max() else { return 0 }
    return min(Self.waitMaxMs, max(0, worst + Self.neededMs + Self.marginMs))
  }

  /// A frame that came `leadMs` before it is due, while a picture waits `pictureMs`. The answer: how much later
  /// everything must be placed from now on, 0 for nothing.
  public mutating func came(leadMs: Int, pictureMs: Int, now: Int) -> Int {
    // The hub begins with what it has kept, seconds of it at once: that says nothing of how late sound is.
    if cameAtMs == nil, leadMs < 0 { readsFromMs = now + Self.catchUpMs }
    let hasStood = cameAtMs.map { now - $0 >= Self.stoodMs } ?? false
    cameAtMs = now
    let wantedMs = Self.neededMs + Self.marginMs - leadMs
    if hasStood {
      shortSinceMs = nil
      if pictureMs + wantedMs > Self.waitMaxMs { readsFromMs = now + Self.catchUpMs }
    }
    guard now >= readsFromMs, leadMs > -Self.ancientMs else { return 0 }
    let part = now / (Self.rememberMs / 5)
    let lag = pictureMs - leadMs
    lags = lags.filter { $0.part > part - 5 && $0.part <= part }
    if let last = lags.last, last.part == part { lags[lags.count - 1].worstMs = max(last.worstMs, lag) } else { lags.append((part, lag)) }
    guard leadMs < Self.neededMs else {
      // One frame in time does not end it: an uneven way has both. A whole second without a short one does.
      if let since = shortSinceMs, now - since > 1000 { shortSinceMs = nil }
      return 0
    }
    if hasStood { return wantedMs }
    shortestMs = shortSinceMs == nil ? leadMs : min(shortestMs, leadMs)
    shortFrames = shortSinceMs == nil ? 1 : shortFrames + 1
    let since = shortSinceMs ?? now
    shortSinceMs = since
    guard now - since >= Self.shortMaxMs, shortFrames >= Self.shortFramesMin else { return 0 }
    shortSinceMs = nil
    return max(0, min(Self.neededMs + Self.marginMs - shortestMs, Self.waitMaxMs - pictureMs))
  }

  /// The timeline moved by something else: what was short with the old place says nothing of the new one.
  public mutating func moved() { shortSinceMs = nil }
}
