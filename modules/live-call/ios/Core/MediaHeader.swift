import Foundation

/// What a binary message is. A code that is not here belongs to a later version, and the message is skipped.
public enum MediaKind: UInt8, CaseIterable, Sendable {
  case videoConfig = 1
  case videoUnit = 2
  case audioConfig = 3
  case audioFrame = 4
  case still = 5
  case voice = 6

  /// The largest payload of one message on the carrier: what is larger travels in pieces.
  var maxBytes: Int {
    let piece = LiveProtocol.messageMaxBytes - LiveProtocol.headerBytes
    switch self {
    case .videoConfig: return 32 * 1024
    case .videoUnit, .still: return piece
    case .audioConfig: return 1024
    case .audioFrame: return 8 * 1024
    case .voice: return 4 * 1024
    }
  }

  var travelsInPieces: Bool { self == .videoUnit || self == .still }
}

/// Why a message was not taken. None of them ends a connection by itself.
public enum MediaRefusal: String, Error, Equatable, Sendable {
  case unknownKind = "unknown-kind"
  case truncated
  case badHeaderLength = "bad-header-length"
  case empty
  case tooLarge = "too-large"
  case unknownCodec = "unknown-codec"
  case malformed
}

/// The header of a binary message, big-endian: u8 kind, u8 flags, u16 length of the header, u32 number, u32 time in ms,
/// u16 presentation minus decode time, u16 epoch (which config), u16 run (which source), u16 stream.
public struct MediaHeader: Equatable, Sendable {
  public let kind: MediaKind
  public let flags: UInt8
  public let seq: UInt32
  public let timeMs: UInt32
  public let ptsMinusDtsMs: UInt16
  public let epoch: UInt16
  public let run: UInt16
  public let stream: UInt16

  static let discontinuityBit: UInt8 = 2
  static let moreBit: UInt8 = 16

  /// The time or the source jumped before this message.
  public var isAfterJump: Bool { flags & Self.discontinuityBit != 0 }
  var hasMore: Bool { flags & Self.moreBit != 0 }
}

public struct MediaMessage: Equatable, Sendable {
  public let header: MediaHeader
  public let payload: Data
}

public enum MediaWire {
  /// Reads one message. It never traps, whatever the bytes are.
  public static func read(_ message: Data) -> Result<MediaMessage, MediaRefusal> {
    let bytes = [UInt8](message)
    guard bytes.count >= LiveProtocol.headerBytes else { return .failure(.truncated) }
    guard let kind = MediaKind(rawValue: bytes[0]) else { return .failure(.unknownKind) }
    let header = MediaHeader(
      kind: kind, flags: bytes[1], seq: u32(bytes, 4), timeMs: u32(bytes, 8), ptsMinusDtsMs: u16(bytes, 12),
      epoch: u16(bytes, 14), run: u16(bytes, 16), stream: u16(bytes, 18))
    guard header.stream != 0 else { return .failure(.malformed) }
    let length = Int(u16(bytes, 2))
    guard length >= LiveProtocol.headerBytes else { return .failure(.badHeaderLength) }
    guard length <= bytes.count else { return .failure(.truncated) }
    guard length < bytes.count else { return .failure(.empty) }
    guard bytes.count <= LiveProtocol.messageMaxBytes, bytes.count - length <= kind.maxBytes else {
      return .failure(.tooLarge)
    }
    guard !header.hasMore || kind.travelsInPieces else { return .failure(.malformed) }
    return .success(MediaMessage(header: header, payload: Data(bytes[length...])))
  }

  /// One frame of voice. The counters go round at 32 bits. `nil`: no frame the hub would take.
  public static func voice(seq: Int, timeMs: Int, stream: Int, payload: [UInt8]) -> Data? {
    guard seq >= 0, timeMs >= 0, (1...0xffff).contains(stream) else { return nil }
    guard (1...VoiceRate.frameBytes).contains(payload.count) else { return nil }
    var bytes: [UInt8] = [MediaKind.voice.rawValue, 0]
    put(&bytes, LiveProtocol.headerBytes, bytes: 2)
    put(&bytes, seq, bytes: 4)
    put(&bytes, timeMs, bytes: 4)
    // No presentation offset, no epoch, no run.
    put(&bytes, 0, bytes: 6)
    put(&bytes, stream, bytes: 2)
    return Data(bytes + payload)
  }

  static func u16(_ bytes: [UInt8], _ at: Int) -> UInt16 { UInt16(bytes[at]) << 8 | UInt16(bytes[at + 1]) }

  static func u32(_ bytes: [UInt8], _ at: Int) -> UInt32 { UInt32(u16(bytes, at)) << 16 | UInt32(u16(bytes, at + 2)) }

  private static func put(_ into: inout [UInt8], _ value: Int, bytes: Int) {
    for shift in (0..<bytes).reversed() { into.append(UInt8(truncatingIfNeeded: value >> (shift * 8))) }
  }
}
