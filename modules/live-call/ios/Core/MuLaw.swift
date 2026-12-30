/// G.711 mu-law, the voice of the talk plane.
public enum MuLaw {
  private static let bias = 0x84
  private static let clip = 32_635
  /// Digital silence.
  public static let silence: UInt8 = 0xff

  public static func encode(_ sample: Int16) -> UInt8 {
    let sign = sample < 0 ? 0x80 : 0
    let value = min(abs(Int(sample)), clip) + bias
    var exponent = 7
    while exponent > 0, value & (0x80 << exponent) == 0 { exponent -= 1 }
    return UInt8(truncatingIfNeeded: ~(sign | exponent << 4 | (value >> (exponent + 3)) & 0x0f))
  }

  public static func decode(_ byte: UInt8) -> Int16 {
    let value = Int(~byte)
    let magnitude = (((value & 0x0f) << 3) + bias) << ((value >> 4) & 0x07) - bias
    return Int16(value & 0x80 != 0 ? -magnitude : magnitude)
  }
}
