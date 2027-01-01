import Foundation

public enum Placement: Equatable, Sendable {
  /// On the timeline the sound and the layer share, in ms.
  case show(atMs: Int)
  /// Too late to be seen, or sent only so that the next ones can be decoded.
  case decodeOnly
}

/// What became of the timeline under a sound that is already placed.
public enum TimelineMove: Equatable, Sendable {
  case none
  /// From now on everything is later: what is placed stays true, and a pause follows it.
  case later
  /// What is placed would be heard over what comes now: it is no longer true.
  case earlier
}

/// Where a picture belongs on the timeline of the view: about `targetMs` after it could have been shown at the
/// earliest, so that an uneven way does not show. The sound is placed with the same offset, so the two agree by
/// construction, whichever of them drives the timeline. While there is sound the pictures wait as long as the sound
/// needs (`SoundLead`). It holds no clock: it is given `now` of that timeline.
public struct PictureClock: Sendable {
  public static let targetMs = 120
  /// More than this ahead is delay nobody needs: a stall ended, or the camera's clock is fast.
  static let aheadMaxMs = 400
  /// With sound: adding its renderer stops the timeline for a moment, and that wait is worn off by the speed.
  static let aheadMaxWithSoundMs = 1800
  /// Nothing but late pictures for so long: the way is longer now, and the timeline moves.
  static let lateMaxMs = 200
  static let backMaxMs = 1000

  /// Moment on the timeline minus time of the stream.
  public private(set) var offsetMs: Int?
  private var lastRun: Int?
  private var lastTimeMs = 0
  private var lateSinceMs: Int?
  /// How often the timeline was moved since the start: a measure of an uneven way.
  public private(set) var moves = 0

  /// The most the timeline runs faster or slower than its own clock: half a percent, which nobody hears or sees.
  public static let trimMax = 0.005
  /// A speed is told in steps of this, and changed once in so long at most: each change is one more for the sound.
  static let trimStep = 0.0005
  static let trimEveryMs = 2000
  /// How strongly the speed answers to pictures that wait longer or shorter than the target: one part in this for
  /// each ms, and as much again for each `2 * trimGainMs` the difference lasts, which is the part that learns a drift.
  static let trimGainMs = 10_000.0
  /// Each change of speed costs the sound about a tenth of a second: the system throws away what its renderer holds.
  /// So with sound the speed is changed only for a wait this much too long, held until the wait is right, and then set
  /// to the drift that was seen.
  static let soundBandMs = 300.0
  static let soundSettledMs = 20.0
  /// A drift is read from a wait that took at least so long to go astray; faster, it was a step and no drift.
  static let soundDriftAfterMs = 60_000
  /// Over so long the waits are evened out, so that an uneven way is not taken for a drift.
  static let trimSmoothMs = 2000.0
  /// One picture counts for no more than this, so that the old one a line that stood delivers does not look like a wait
  /// that grew short.
  static let trimWeightMaxMs = 100.0

  /// How fast the timeline should run now, 1 being the speed of its own clock. A camera whose clock runs steadily
  /// fast or slow is followed by this, within `trimMax`, and the timeline is not moved for it.
  public private(set) var rate = 1.0
  /// How long the pictures really wait, evened out, in ms.
  private var waited = Double(targetMs)
  private var waitsOver: Double { waited - Double(waitMs) }
  /// The part of the speed that was learned: the drift of the camera's clock.
  private var learned = 0.0
  private var trimmedAtMs: Int?
  private var rateAtMs: Int?
  /// With sound: since when the speed is the drift's, `nil` while a wait is being put right.
  private var settledAtMs: Int?

  /// `nil`: nobody listens.
  private var sound: SoundLead?

  public init() {}

  /// How long a picture should wait now.
  public var waitMs: Int { max(Self.targetMs, sound?.waitMs ?? 0) }

  /// Muted, the pictures go back to their own wait by the speed of the timeline, which nobody sees.
  public mutating func listens(_ isOn: Bool) {
    guard isOn != (sound != nil) else { return }
    sound = isOn ? SoundLead() : nil
    settledAtMs = trimmedAtMs
    // Before the first sound, so that it is no change for it.
    if isOn { rate = 1 + Self.stepped(learned) }
  }

  public mutating func place(_ unit: PictureUnit, now: Int) -> (placement: Placement, moved: TimelineMove) {
    if let lastRun, unit.isAfterJump || unit.run != lastRun || unit.timeMs < lastTimeMs - Self.backMaxMs {
      offsetMs = nil
      lateSinceMs = nil
      // The camera is the same one and so is its clock: what was learned of it stays.
      trimmedAtMs = nil
    }
    lastRun = unit.run
    lastTimeMs = unit.timeMs
    guard !unit.isBurst else { return (.decodeOnly, .none) }
    guard let offset = offsetMs else {
      offsetMs = now + waitMs - unit.timeMs
      waited = Double(waitMs)
      trimmedAtMs = now
      return (.show(atMs: now + waitMs), .none)
    }
    let aheadMs = unit.timeMs + offset - now
    trim(aheadMs: aheadMs, now: now)
    if aheadMs < 0 {
      let since = lateSinceMs ?? now
      lateSinceMs = since
      guard now - since >= Self.lateMaxMs else { return (.decodeOnly, .none) }
      return (move(to: unit, now: now), .later)
    }
    lateSinceMs = nil
    if aheadMs > (sound == nil ? Self.aheadMaxMs : Self.aheadMaxWithSoundMs) { return (move(to: unit, now: now), .earlier) }
    return (.show(atMs: unit.timeMs + offset), .none)
  }

  /// When a frame of sound of that stream time plays; it may be over already. `nil`: no picture has set the timeline
  /// yet. Sound that keeps coming too short before it is due moves the timeline later, pictures included.
  public mutating func soundAt(timeMs: Int, now: Int) -> Int? {
    guard let offset = offsetMs else { return nil }
    let laterMs = sound?.came(leadMs: timeMs + offset - now, pictureMs: Int(waited.rounded()), now: now) ?? 0
    guard laterMs > 0 else { return timeMs + offset }
    offsetMs = offset + laterMs
    waited += Double(laterMs)
    lateSinceMs = nil
    moves += 1
    return timeMs + offset + laterMs
  }

  public mutating func clear() { self = PictureClock() }

  /// Pictures that wait longer than the target: the camera's clock is ahead, and the timeline runs a little faster
  /// until they do not. Shorter: slower. The learned part holds the speed once the waits are at the target again.
  private mutating func trim(aheadMs: Int, now: Int) {
    let passedMs = Double(min(1000, max(0, now - (trimmedAtMs ?? now))))
    trimmedAtMs = now
    waited += (Double(aheadMs) - waited) * min(passedMs, Self.trimWeightMaxMs) / Self.trimSmoothMs
    guard sound == nil else { return trimForSound(now: now) }
    let bound = -Self.trimMax...Self.trimMax
    // At its bound the speed cannot answer any more: learning on would hold it there long after the wait is right.
    if abs(waitsOver / Self.trimGainMs + learned) < Self.trimMax || waitsOver * learned < 0 {
      learned = (learned + waitsOver * passedMs / (2 * Self.trimGainMs * Self.trimGainMs)).clamped(to: bound)
    }
    let wanted = Self.stepped((waitsOver / Self.trimGainMs + learned).clamped(to: bound))
    guard abs(1 + wanted - rate) >= Self.trimStep / 2, rateAtMs.map({ now - $0 >= Self.trimEveryMs }) ?? true else { return }
    rate = 1 + wanted
    rateAtMs = now
  }

  private mutating func trimForSound(now: Int) {
    guard let since = settledAtMs else {
      guard waitsOver <= Self.soundSettledMs else { return }
      rate = 1 + Self.stepped(learned)
      settledAtMs = now
      return
    }
    // Too short is the matter of `soundAt`: a step of a few ms costs the sound less than a change of speed.
    guard waitsOver >= Self.soundBandMs else { return }
    if now - since >= Self.soundDriftAfterMs {
      learned = (rate - 1 + waitsOver / Double(now - since)).clamped(to: -Self.trimMax...Self.trimMax)
    }
    rate = 1 + Self.trimMax
    settledAtMs = nil
  }

  private static func stepped(_ speed: Double) -> Double { (speed / trimStep).rounded() * trimStep }

  private mutating func move(to unit: PictureUnit, now: Int) -> Placement {
    offsetMs = now + waitMs - unit.timeMs
    lateSinceMs = nil
    waited = Double(waitMs)
    sound?.moved()
    moves += 1
    return .show(atMs: now + waitMs)
  }
}

/// Which picture is on the screen now, from when each one was placed. The display layer says nothing per picture, so
/// this is asked with the timeline's `now`.
public struct PresentedTrack: Sendable {
  public struct Entry: Equatable, Sendable {
    public let atMs: Int
    public let timeMs: Int
    public let run: Int
  }

  static let entriesMax = 64
  private var waiting: [Entry] = []
  public private(set) var shown: Entry?

  public init() {}

  public var nextAtMs: Int? { waiting.first?.atMs }
  /// The newest moment a picture is placed at: what waits here is from `now` to it.
  public var newestAtMs: Int? { waiting.last?.atMs ?? shown?.atMs }

  public mutating func placed(atMs: Int, timeMs: Int, run: Int) {
    waiting = Array((waiting + [Entry(atMs: atMs, timeMs: timeMs, run: run)]).suffix(Self.entriesMax))
  }

  /// `true`: another picture than at the last question.
  public mutating func advance(now: Int) -> Bool {
    let due = waiting.prefix { $0.atMs <= now }.count
    guard due > 0 else { return false }
    shown = waiting[due - 1]
    waiting = Array(waiting.dropFirst(due))
    return true
  }

  public mutating func clear() { self = PresentedTrack() }
}

/// When the camera took a picture, from what the hub says of each run: `atMs + (time - ptsBase) * rate`.
public struct RunMoments: Sendable {
  private var runs: [Int: (atMs: Int, rate: Double, ptsBase: Int)] = [:]
  private var order: [Int] = []

  public init() {}

  public mutating func told(run: Int, atMs: Int, rate: Double, ptsBase: Int) {
    runs[run] = (atMs, rate, ptsBase)
    order = Array((order.filter { $0 != run } + [run]).suffix(4))
    runs = runs.filter { order.contains($0.key) }
  }

  /// Epoch ms. `nil`: the hub has not said where that run stands.
  public func moment(timeMs: Int, run: Int) -> Int? {
    guard let known = runs[run] else { return nil }
    let ahead = Int(UInt32(truncatingIfNeeded: timeMs) &- UInt32(truncatingIfNeeded: known.ptsBase))
    return known.atMs + Int((Double(ahead) * known.rate).rounded())
  }
}

/// When a picture is confirmed: often enough for the hub to steer by, seldom enough to cost nothing.
public struct AckPace: Sendable {
  public static let everyMs = 250
  public static let everyBytes = 256 * 1024
  private var lastAt: Int?
  private var bytes = 0

  public init() {}

  public mutating func isDue(now: Int, size: Int) -> Bool {
    bytes += size
    guard lastAt.map({ now - $0 >= Self.everyMs }) ?? true || bytes >= Self.everyBytes else { return false }
    lastAt = now
    bytes = 0
    return true
  }
}

/// Pictures the layer could not take yet. Bounded in number and in bytes: past either the whole backlog is thrown
/// away, because a decoder cannot go on after a hole, and the caller asks for a keyframe.
public struct PictureBacklog<Item> {
  public static var itemsMax: Int { 240 }
  public static var bytesMax: Int { 8 * 1024 * 1024 }
  private var items: [(item: Item, bytes: Int)] = []
  public private(set) var bytes = 0

  public init() {}

  public var isEmpty: Bool { items.isEmpty }
  public var count: Int { items.count }

  /// `false`: it ran over and is empty now, this one included.
  public mutating func add(_ item: Item, bytes size: Int) -> Bool {
    guard items.count < Self.itemsMax, bytes + size <= Self.bytesMax else {
      clear()
      return false
    }
    items.append((item, size))
    bytes += size
    return true
  }

  public mutating func next() -> Item? {
    guard !items.isEmpty else { return nil }
    let first = items.removeFirst()
    bytes -= first.bytes
    return first.item
  }

  public mutating func clear() {
    items = []
    bytes = 0
  }
}

/// How long to wait before the next dial after a lost carrier. `nil`: no more dials.
public enum RetryPace {
  public static let waitsMs = [300, 1000, 2000, 4000, 4000]

  public static func waitMs(attempt: Int) -> Int? { waitsMs.indices.contains(attempt) ? waitsMs[attempt] : nil }
}

extension Double {
  fileprivate func clamped(to range: ClosedRange<Double>) -> Double { Swift.min(range.upperBound, Swift.max(range.lowerBound, self)) }
}
