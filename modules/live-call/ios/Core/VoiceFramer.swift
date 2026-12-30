/// 40 ms of a voice, ready for the wire.
public struct VoiceFrame: Equatable, Sendable {
  public let payload: [UInt8]
  /// When its first sample was spoken, on the clock of the caller.
  public let spokenAtMs: Int
}

/// Cuts what a microphone gives, 16 bit at 8 kHz in pieces of any size, into frames of 320 bytes.
public struct VoiceFramer: Sendable {
  private var waiting: [UInt8] = []

  public init() {}

  /// `endedAtMs`: when the last of `samples` was spoken.
  public mutating func add(_ samples: [Int16], endedAtMs: Int) -> [VoiceFrame] {
    let all = waiting + samples.map(MuLaw.encode)
    let size = VoiceRate.frameBytes
    let whole = all.count / size
    waiting = Array(all[(whole * size)...])
    return (0..<whole).map { index in
      let first = index * size
      let behindMs = (all.count - first) * 1000 / VoiceRate.samplesPerSecond
      return VoiceFrame(payload: Array(all[first..<first + size]), spokenAtMs: endedAtMs - behindMs)
    }
  }

  /// What is left of a microphone that was closed is not the beginning of the next words.
  public mutating func clear() { waiting = [] }
}
