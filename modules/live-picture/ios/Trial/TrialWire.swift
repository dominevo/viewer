import Foundation

#if canImport(LiveCallCore)
  import LiveCallCore
#elseif canImport(DominevoLiveCall)
  import DominevoLiveCall
#endif
#if canImport(LivePictureCore)
  import LivePictureCore
#endif

/// Writes what a hub writes, for a trial and for the tests: the phone itself only ever reads these.
public enum TrialWire {
  public static let keyframe: UInt8 = 1
  public static let jump: UInt8 = 2
  public static let burst: UInt8 = 4
  static let more: UInt8 = 16

  public struct Head: Sendable {
    public var kind: MediaKind
    public var flags: UInt8
    public var seq: Int
    public var timeMs: Int
    public var epoch: Int
    public var run: Int
    public var stream: Int

    public init(kind: MediaKind, flags: UInt8 = 0, seq: Int, timeMs: Int, epoch: Int = 1, run: Int = 1, stream: Int = 1) {
      self.kind = kind
      self.flags = flags
      self.seq = seq
      self.timeMs = timeMs
      self.epoch = epoch
      self.run = run
      self.stream = stream
    }
  }

  /// The messages to put on the carrier, in order: one when it fits.
  public static func messages(_ head: Head, _ payload: Data, pieceBytes: Int = LiveProtocol.messageMaxBytes) -> [Data] {
    let room = pieceBytes - LiveProtocol.headerBytes
    let count = max(1, (payload.count + room - 1) / room)
    return (0..<count).map { at in
      let piece = payload.subdata(in: (payload.startIndex + at * room)..<(payload.startIndex + min(payload.count, (at + 1) * room)))
      var bytes: [UInt8] = [head.kind.rawValue, head.flags | (at < count - 1 ? more : 0)]
      put(&bytes, LiveProtocol.headerBytes, 2)
      put(&bytes, head.seq, 4)
      put(&bytes, head.timeMs, 4)
      put(&bytes, 0, 2)
      put(&bytes, head.epoch, 2)
      put(&bytes, head.run, 2)
      put(&bytes, head.stream, 2)
      return Data(bytes) + piece
    }
  }

  public static func config(_ config: PictureConfig) -> Data {
    var bytes: [UInt8] = [config.codec.rawValue, 0]
    put(&bytes, config.width, 2)
    put(&bytes, config.height, 2)
    bytes += [UInt8(config.codecString.utf8.count), UInt8(config.parameterSets.count)]
    bytes += Array(config.codecString.utf8)
    for set in config.parameterSets {
      put(&bytes, set.count, 2)
      bytes += set
    }
    return Data(bytes)
  }

  /// NAL units without start codes -> the payload of a picture.
  public static func unit(_ nals: [Data]) -> Data {
    nals.reduce(into: Data()) { whole, nal in
      var length: [UInt8] = []
      put(&length, nal.count, 4)
      whole.append(contentsOf: length)
      whole.append(nal)
    }
  }

  static func put(_ into: inout [UInt8], _ value: Int, _ bytes: Int) {
    for shift in (0..<bytes).reversed() { into.append(UInt8(truncatingIfNeeded: value >> (shift * 8))) }
  }
}
