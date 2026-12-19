import Foundation

/// G.711 µ-law, the wire audio of the talk plane and of the household intercom (8 kHz, mono, one byte per sample).
/// Pure: the platform layer resamples the microphone to 16-bit 8 kHz PCM and hands the samples here.
public enum MuLaw {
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

  /// The 16-bit value of a µ-law byte: the intercom's playback decodes with it, and the encoder is tested against it.
  public static func decode(_ byte: UInt8) -> Int16 {
    let value = Int(~byte)
    let exponent = (value >> 4) & 0x07
    let magnitude = (((value & 0x0F) << 3) + bias) << exponent
    let sample = magnitude - bias
    return Int16(value & 0x80 != 0 ? -sample : sample)
  }

  /// The µ-law byte of digital silence.
  public static let silence: UInt8 = 0xFF

  /// A float sample in -1...1 (what the audio engine delivers) as 16-bit, clamped.
  public static func pcm16(_ sample: Float) -> Int16 {
    Int16((max(-1, min(1, sample)) * 32_767).rounded())
  }
}
