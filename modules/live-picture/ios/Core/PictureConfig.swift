import Foundation

#if canImport(LiveCallCore)
  import LiveCallCore
#elseif canImport(DominevoLiveCall)
  import DominevoLiveCall
#endif

public enum PictureCodec: UInt8, Equatable, Sendable {
  case h264 = 1
  case h265 = 2
}

/// What a decoder needs before the first picture. Two of them are the same config when every byte is: the hub sends
/// one at the start of every run, and most of the time it is the one the decoder already has.
public struct PictureConfig: Equatable, Sendable {
  public let codec: PictureCodec
  public let width: Int
  public let height: Int
  /// The exact string a decoder is asked about, for example `avc1.4d001e`.
  public let codecString: String
  /// Without start codes. H.264: sequence and picture sets; H.265: video, sequence and picture sets.
  public let parameterSets: [Data]

  static let fixedBytes = 8
  static let setsMax = 32

  public init(codec: PictureCodec, width: Int, height: Int, codecString: String, parameterSets: [Data]) {
    self.codec = codec
    self.width = width
    self.height = height
    self.codecString = codecString
    self.parameterSets = parameterSets
  }

  /// u8 codec, u8 0, u16 width, u16 height, u8 length of the codec string, u8 number of sets, the string, then per
  /// set u16 length and the NAL. What follows is a later addition. It never traps, whatever the bytes are.
  public static func read(_ payload: Data) -> Result<PictureConfig, MediaRefusal> {
    let bytes = [UInt8](payload)
    guard bytes.count >= fixedBytes else { return .failure(.truncated) }
    guard let codec = PictureCodec(rawValue: bytes[0]) else { return .failure(.unknownCodec) }
    let width = Int(bytes[2]) << 8 | Int(bytes[3])
    let height = Int(bytes[4]) << 8 | Int(bytes[5])
    let textEnd = fixedBytes + Int(bytes[6])
    let count = Int(bytes[7])
    guard width > 0, height > 0, (1...setsMax).contains(count) else { return .failure(.malformed) }
    guard bytes.count >= textEnd else { return .failure(.truncated) }
    let text = bytes[fixedBytes..<textEnd]
    guard (1...64).contains(text.count), text.allSatisfy({ (0x21...0x7e).contains($0) }) else { return .failure(.malformed) }
    var sets: [Data] = []
    var at = textEnd
    for _ in 0..<count {
      guard at + 2 <= bytes.count else { return .failure(.truncated) }
      let length = Int(bytes[at]) << 8 | Int(bytes[at + 1])
      guard length > 0 else { return .failure(.malformed) }
      guard at + 2 + length <= bytes.count else { return .failure(.truncated) }
      sets.append(Data(bytes[(at + 2)..<(at + 2 + length)]))
      at += 2 + length
    }
    return .success(
      PictureConfig(codec: codec, width: width, height: height, codecString: String(decoding: text, as: UTF8.self), parameterSets: sets))
  }
}

/// What this device decodes, asked once of the system and then only read.
public struct CodecRule: Equatable, Sendable {
  public let decodesH265: Bool

  public init(decodesH265: Bool) { self.decodesH265 = decodesH265 }

  /// By the exact string the hub names. One that is neither H.264 nor H.265 is a no.
  public func decodes(_ codecString: String) -> Bool {
    let family = codecString.prefix(4).lowercased()
    if family == "avc1" || family == "avc3" { return true }
    if family == "hvc1" || family == "hev1" { return decodesH265 }
    return false
  }
}

/// One picture: every NAL with its u32 length before it, which is also what the system's decoder takes.
public struct PictureUnit: Equatable, Sendable {
  public let seq: Int
  public let timeMs: Int
  public let run: Int
  public let epoch: Int
  public let isKeyframe: Bool
  public let isAfterJump: Bool
  /// Decode, do not show: a newer one waits behind it.
  public let isBurst: Bool
  public let payload: Data

  public init(seq: Int, timeMs: Int, run: Int, epoch: Int, isKeyframe: Bool, isAfterJump: Bool, isBurst: Bool, payload: Data) {
    self.seq = seq
    self.timeMs = timeMs
    self.run = run
    self.epoch = epoch
    self.isKeyframe = isKeyframe
    self.isAfterJump = isAfterJump
    self.isBurst = isBurst
    self.payload = payload
  }

  static let keyframeBit: UInt8 = 1
  static let burstBit: UInt8 = 4
  static let moreBit: UInt8 = 16
  public static let nalsMax = 4096

  /// Every length leads to the next one and the last to the end, and no NAL is empty.
  public static func isWellFormed(_ payload: Data) -> Bool {
    let count = payload.count
    guard count > 4 else { return false }
    return payload.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) -> Bool in
      var at = 0
      var nals = 0
      while at < count {
        guard at + 4 <= count, nals < nalsMax else { return false }
        let length = Int(bytes[at]) << 24 | Int(bytes[at + 1]) << 16 | Int(bytes[at + 2]) << 8 | Int(bytes[at + 3])
        guard length > 0, at + 4 + length <= count else { return false }
        at += 4 + length
        nals += 1
      }
      return true
    }
  }
}
