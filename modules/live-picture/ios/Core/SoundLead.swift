import Foundation

/// How long the pictures must wait so that the sound is heard at all. A frame of sound reaches the phone later than the
/// picture of its moment (the camera and the hub code it in blocks), and the system's sound renderer plays nothing that
/// it is given in the last moment before it is due: it takes the frame, and is silent. So while there is sound the view
/// waits for both. It holds no clock: it is given `now` of the timeline.
public struct SoundLead: Sendable {
  /// What the renderer needs before a frame is due. Measured: under 100 ms some is not played, and under 50 ms nothing.
  public static let neededMs = 150
  /// Beyond it, so that a way a little more uneven than the last time moves nothing again: each move is a short pause.
  static let marginMs = 50
  /// The most the pictures wait for the sound. A frame that would need more is left out rather than the picture grown
  /// old: it is not remembered and moves nothing.
  public static let waitMaxMs = 1200
  /// A lag is remembered for this, in parts of a fifth, so that the wait follows the worst of an uneven way.
  static let rememberMs = 10_000
  /// What tells a frame the hub had kept from a live one. A hub begins, at the start and after each unmute, with
  /// seconds of older sound: frames that are behind the newest picture by much more than live ones, and ever less
  /// from one to the next, because a row of them is sent while hardly a picture is. A live frame is behind the newest
  /// picture by as much as the frame so many before it, however late both came. So a frame that is this much less
  /// behind than that one was kept, and so is one with too few before it to tell: it says nothing of how late sound is.
  /// A wait longer than needed by this is taken back (`PictureClock`), once no frame used it for as long as a lag is
  /// remembered: a line that stands again and again keeps the wait that covers it.
  public static let spareMs = 120
  static let keptFrames = 8
  static let keptGainMs = 100

  private var lags: [(part: Int, worstMs: Int)] = []
  /// When a live frame last came so short before its moment that a wait shorter by `spareMs` would have lost it.
  public private(set) var usedAtMs: Int?
  /// Of the last frames, how far each was behind the newest picture on the stream's own time.
  private var behinds: [Int] = []

  public init() {}

  /// How long the pictures should wait, or 0 with no sound heard yet.
  public var waitMs: Int { lags.map(\.worstMs).max().map { $0 + Self.neededMs + Self.marginMs } ?? 0 }

  /// A frame that came `leadMs` before it is due and is `behindMs` older than the newest picture that came, while a
  /// picture waits `pictureMs`. The answer: how much later everything must be placed from now on so that this frame is
  /// heard, 0 for nothing.
  public mutating func came(leadMs: Int, behindMs: Int, pictureMs: Int, now: Int) -> Int {
    let before = behinds.count == Self.keptFrames ? behinds.first : nil
    behinds = Array((behinds + [behindMs]).suffix(Self.keptFrames))
    guard let before, before - behindMs < Self.keptGainMs else { return 0 }
    let lag = pictureMs - leadMs
    guard lag + Self.neededMs + Self.marginMs <= Self.waitMaxMs else { return 0 }
    let part = now / (Self.rememberMs / 5)
    lags = lags.filter { $0.part > part - 5 && $0.part <= part }
    if let newest = lags.last, newest.part == part { lags[lags.count - 1].worstMs = max(newest.worstMs, lag) } else { lags.append((part, lag)) }
    // Nor is it taken back before a row of frames was read for that long.
    if leadMs < Self.neededMs + Self.marginMs + Self.spareMs || usedAtMs == nil { usedAtMs = now }
    return leadMs < Self.neededMs ? Self.neededMs + Self.marginMs - leadMs : 0
  }
}
