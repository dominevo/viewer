import Foundation

/// The walkie's audio constants: G.711 µ-law, 8 kHz mono, 20 ms frames of 160 bytes, no header.
public enum WalkieAudio {
  public static let sampleRate = 8_000
  public static let frameMs = 20
  public static let frameBytes = 160
}

/// Packs µ-law bytes (or 16-bit PCM) into the 20 ms frames the send socket carries. The microphone's buffers do not
/// line up with the frame size, so the remainder waits for the next buffer.
public struct WalkieFramer: Equatable {
  private var pending: [UInt8] = []

  public init() {}

  public var pendingCount: Int { pending.count }

  /// Every complete frame the new bytes finish, in order.
  public mutating func append(_ bytes: [UInt8]) -> [Data] {
    pending.append(contentsOf: bytes)
    var frames: [Data] = []
    var offset = 0
    while pending.count - offset >= WalkieAudio.frameBytes {
      frames.append(Data(pending[offset..<offset + WalkieAudio.frameBytes]))
      offset += WalkieAudio.frameBytes
    }
    if offset > 0 { pending.removeFirst(offset) }
    return frames
  }

  public mutating func append(pcm samples: [Int16]) -> [Data] { append(MuLaw.encode(samples)) }

  /// The tail of an utterance as one full frame (padded with silence), or nil when there is none: the hub's receivers
  /// then never see a short frame.
  public mutating func flush() -> Data? {
    guard !pending.isEmpty else { return nil }
    let padding = [UInt8](repeating: MuLaw.silence, count: WalkieAudio.frameBytes - pending.count)
    defer { pending.removeAll() }
    return Data(pending + padding)
  }
}

/// The playback queue of a receiver. The hub replays up to 150 frames (3 s) the moment the socket opens and then
/// streams live, so frames arrive in bursts. It waits for a short pre-buffer before the first sample (and again after
/// running dry), keeps every frame of the replay, and drops from the OLDEST end when the backlog passes the ceiling.
public struct WalkiePlayoutQueue: Equatable {
  public let prebufferFrames: Int
  public let maxQueuedFrames: Int

  public private(set) var underruns = 0
  public private(set) var droppedFrames = 0
  public private(set) var isFinished = false
  private var frames: [Data] = []
  private var partial = Data()
  private var playing = false

  public init(prebufferMs: Int = 100, maxQueuedMs: Int = 4_000) {
    prebufferFrames = max(prebufferMs / WalkieAudio.frameMs, 1)
    maxQueuedFrames = max(maxQueuedMs / WalkieAudio.frameMs, prebufferFrames)
  }

  public var queuedFrames: Int { frames.count }
  public var queuedMs: Int { frames.count * WalkieAudio.frameMs }
  /// Finished and everything was played.
  public var isDrained: Bool { isFinished && frames.isEmpty && partial.isEmpty }

  /// Queues what arrived (any length: a frame split across two messages is joined). Returns the frames dropped to stay
  /// under the ceiling; the caller logs them.
  @discardableResult
  public mutating func push(_ data: Data) -> Int {
    guard !isFinished else { return 0 }
    partial.append(data)
    while partial.count >= WalkieAudio.frameBytes {
      frames.append(Data(partial.prefix(WalkieAudio.frameBytes)))
      partial.removeFirst(WalkieAudio.frameBytes)
    }
    let excess = frames.count - maxQueuedFrames
    guard excess > 0 else { return 0 }
    frames.removeFirst(excess)
    droppedFrames += excess
    return excess
  }

  /// The stream is over: what is queued plays out whatever the pre-buffer says, and a short tail is padded.
  public mutating func finish() {
    guard !isFinished else { return }
    if !partial.isEmpty {
      frames.append(partial + Data(repeating: MuLaw.silence, count: WalkieAudio.frameBytes - partial.count))
      partial.removeAll()
    }
    isFinished = true
  }

  /// Up to `maxFrames` whole frames, or nil while the pre-buffer fills, after the queue ran dry, or once drained. A dry
  /// queue of a live stream counts an underrun and goes back to buffering.
  public mutating func pull(maxFrames: Int) -> Data? {
    guard maxFrames > 0 else { return nil }
    if !playing {
      guard frames.count >= prebufferFrames || (isFinished && !frames.isEmpty) else { return nil }
      playing = true
    }
    guard !frames.isEmpty else {
      if !isFinished {
        underruns += 1
        playing = false
      }
      return nil
    }
    let taken = frames.prefix(maxFrames)
    frames.removeFirst(taken.count)
    return taken.reduce(into: Data()) { $0.append($1) }
  }
}
