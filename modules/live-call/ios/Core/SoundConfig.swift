import Foundation

/// What a decoder needs before the first frame. The rate is the camera's own: it is read, never assumed.
public struct SoundConfig: Equatable, Sendable {
  public let channels: Int
  public let sampleRate: Int
  /// For example `mp4a.40.2`.
  public let codecString: String
  /// The AudioSpecificConfig of the AAC.
  public let specificConfig: Data

  private static let fixedBytes = 8
  private static let aac: UInt8 = 1

  /// u8 codec, u8 channels, u8 and u8 the two lengths, u32 rate, the codec string, the decoder config. What follows
  /// is a later addition.
  public static func read(_ payload: Data) -> Result<SoundConfig, MediaRefusal> {
    let bytes = [UInt8](payload)
    guard bytes.count >= fixedBytes else { return .failure(.truncated) }
    guard bytes[0] == aac else { return .failure(.unknownCodec) }
    let channels = Int(bytes[1])
    let configAt = fixedBytes + Int(bytes[2])
    let end = configAt + Int(bytes[3])
    let rate = Int(MediaWire.u32(bytes, 4))
    guard (1...8).contains(channels), bytes[3] > 0, (1...192_000).contains(rate) else { return .failure(.malformed) }
    guard bytes.count >= end else { return .failure(.truncated) }
    let codec = bytes[fixedBytes..<configAt]
    guard (1...64).contains(codec.count), codec.allSatisfy({ (0x21...0x7e).contains($0) }) else {
      return .failure(.malformed)
    }
    return .success(
      SoundConfig(
        channels: channels, sampleRate: rate, codecString: String(decoding: codec, as: UTF8.self),
        specificConfig: Data(bytes[configAt..<end])))
  }
}
