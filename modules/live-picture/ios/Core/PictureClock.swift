import Foundation

public enum Placement: Equatable, Sendable {
  /// On the timeline the sound and the layer share, in ms.
  case show(atMs: Int)
  /// Too late to be seen, or sent only so that the next ones can be decoded.
  case decodeOnly
}

/// Where a picture belongs on the timeline of the view: about `targetMs` after it could have been shown at the
/// earliest, so that an uneven way does not show. The sound is placed with the same offset, so the two agree by
/// construction, whichever of them drives the timeline. It holds no clock: it is given `now` of that timeline.
public struct PictureClock: Sendable {
  public static let targetMs = 120
  /// More than this ahead is delay nobody needs: a stall ended, or the camera's clock is fast.
  static let aheadMaxMs = 400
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

  public init() {}

  /// `moved`: the offset changed under a sound that may already be placed with the old one.
  public mutating func place(_ unit: PictureUnit, now: Int) -> (placement: Placement, moved: Bool) {
    if let lastRun, unit.isAfterJump || unit.run != lastRun || unit.timeMs < lastTimeMs - Self.backMaxMs {
      offsetMs = nil
      lateSinceMs = nil
    }
    lastRun = unit.run
    lastTimeMs = unit.timeMs
    guard !unit.isBurst else { return (.decodeOnly, false) }
    guard let offset = offsetMs else {
      offsetMs = now + Self.targetMs - unit.timeMs
      return (.show(atMs: now + Self.targetMs), false)
    }
    let aheadMs = unit.timeMs + offset - now
    if aheadMs < 0 {
      let since = lateSinceMs ?? now
      lateSinceMs = since
      guard now - since >= Self.lateMaxMs else { return (.decodeOnly, false) }
      return (move(to: unit, now: now), true)
    }
    lateSinceMs = nil
    if aheadMs > Self.aheadMaxMs { return (move(to: unit, now: now), true) }
    return (.show(atMs: unit.timeMs + offset), false)
  }

  /// When a frame of sound of that stream time plays. `nil`: no picture has set the timeline yet.
  public func soundAt(timeMs: Int) -> Int? { offsetMs.map { timeMs + $0 } }

  public mutating func clear() { self = PictureClock() }

  private mutating func move(to unit: PictureUnit, now: Int) -> Placement {
    offsetMs = now + Self.targetMs - unit.timeMs
    lateSinceMs = nil
    moves += 1
    return .show(atMs: now + Self.targetMs)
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
public struct PictureBacklog<Item>: Sendable where Item: Sendable {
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
