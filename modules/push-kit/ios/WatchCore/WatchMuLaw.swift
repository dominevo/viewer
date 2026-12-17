import Foundation

/// G.711 µ-law, the talk plane's wire audio (8 kHz, mono, one byte per sample). Pure: the watch layer resamples the
/// microphone to 16-bit 8 kHz PCM and hands the samples here.
public enum WatchMuLaw {
  private static let bias = 0x84
  private static let clip = 32_635

  /// ITU-T G.711 µ-law of one 16-bit sample.
  public static func encode(_ sample: Int16) -> UInt8 {
    var value = Int(sample)
    let sign = value < 0 ? 0x80 : 0
    if value < 0 { value = -value }
    value = min(value, clip) + bias
    var exponent = 7
    var mask = 0x4000
    while exponent > 0, value & mask == 0 {
      exponent -= 1
      mask >>= 1
    }
    let mantissa = (value >> (exponent + 3)) & 0x0F
    return UInt8(truncatingIfNeeded: ~(sign | (exponent << 4) | mantissa))
  }

  public static func encode(_ samples: [Int16]) -> [UInt8] { samples.map(encode) }

  /// The 16-bit value of a µ-law byte. The wire never needs it; it is the reference the encoder is tested against.
  public static func decode(_ byte: UInt8) -> Int16 {
    let value = Int(~byte)
    let exponent = (value >> 4) & 0x07
    let magnitude = (((value & 0x0F) << 3) + bias) << exponent
    let sample = magnitude - bias
    return Int16(value & 0x80 != 0 ? -sample : sample)
  }

  /// A float sample in -1...1 (what the audio engine delivers) as 16-bit, clamped.
  public static func pcm16(_ sample: Float) -> Int16 {
    Int16((max(-1, min(1, sample)) * 32_767).rounded())
  }
}

/// Cuts a µ-law byte stream into the 100 ms (800 byte) chunks the talk plane takes. The microphone's buffers do not
/// line up with the chunk size, so the remainder waits for the next buffer.
public struct WatchTalkChunker: Equatable {
  public let chunkBytes: Int
  private var pending: [UInt8] = []

  public init(chunkBytes: Int = WatchTalkWire.chunkBytes) { self.chunkBytes = max(chunkBytes, 1) }

  public var pendingCount: Int { pending.count }

  /// Every complete chunk the new bytes finish, in order.
  public mutating func append(_ bytes: [UInt8]) -> [Data] {
    pending.append(contentsOf: bytes)
    var chunks: [Data] = []
    while pending.count >= chunkBytes {
      chunks.append(Data(pending.prefix(chunkBytes)))
      pending.removeFirst(chunkBytes)
    }
    return chunks
  }

  /// The tail shorter than a chunk (the end of an utterance), or nil when there is none.
  public mutating func flush() -> Data? {
    guard !pending.isEmpty else { return nil }
    defer { pending.removeAll() }
    return Data(pending)
  }
}
