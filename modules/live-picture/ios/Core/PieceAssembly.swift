import Foundation

#if canImport(LiveCallCore)
  import LiveCallCore
#elseif canImport(DominevoLiveCall)
  import DominevoLiveCall
#endif

public enum PieceOutcome: Equatable, Sendable {
  /// More pieces of this picture follow.
  case pending
  case whole(PictureUnit)
  /// This piece, and every later piece of the same picture.
  case refused(PieceRefusal)
}

public enum PieceRefusal: String, Equatable, Sendable {
  case tooLarge = "too-large"
  case tooManyPieces = "too-many-pieces"
  /// A piece of another run or config than the picture it continues.
  case malformed
  /// A piece of a picture that a newer one has replaced.
  case outOfOrder = "out-of-order"
}

/// Puts the pieces of the pictures of ONE stream back together. The carriers deliver in order and lose nothing, so a
/// piece has no index; a newer picture ends an unfinished one. It holds one unfinished picture at most, so its memory
/// is one picture: `unitMaxBytes`.
public struct PieceAssembly: Sendable {
  public static let unitMaxBytes = 4 * 1024 * 1024
  public static let piecesMax = 1024

  private var seq: Int?
  private var run = 0
  private var epoch = 0
  private var flags: UInt8 = 0
  private var timeMs = 0
  private var pieces = 0
  private var held = Data()
  private var refused: PieceRefusal?
  /// The picture of `seq` is over: a late piece of it is refused.
  private var isEnded = false

  public init() {}

  public var waitingBytes: Int { held.count }

  public mutating func take(_ header: MediaHeader, _ payload: Data) -> PieceOutcome {
    let number = Int(header.seq)
    let hasMore = header.flags & PictureUnit.moreBit != 0
    if let seq, seq == number {
      guard !isEnded else { return .refused(.outOfOrder) }
    } else {
      if let seq, !Self.isNewer(number, than: seq) { return .refused(.outOfOrder) }
      begin(header)
    }
    refused = refused ?? refusal(header, payload)
    if let refused {
      held = Data()
      isEnded = !hasMore
      return .refused(refused)
    }
    held.append(payload)
    pieces += 1
    guard !hasMore else { return .pending }
    defer { held = Data() }
    isEnded = true
    return .whole(
      PictureUnit(
        seq: number, timeMs: timeMs, run: run, epoch: epoch, isKeyframe: flags & PictureUnit.keyframeBit != 0,
        isAfterJump: flags & 2 != 0, isBurst: flags & PictureUnit.burstBit != 0, payload: held))
  }

  public mutating func clear() { self = PieceAssembly() }

  private mutating func begin(_ header: MediaHeader) {
    seq = Int(header.seq)
    run = Int(header.run)
    epoch = Int(header.epoch)
    flags = header.flags
    timeMs = Int(header.timeMs)
    pieces = 0
    held = Data()
    refused = nil
    isEnded = false
  }

  private func refusal(_ header: MediaHeader, _ payload: Data) -> PieceRefusal? {
    if Int(header.run) != run || Int(header.epoch) != epoch { return .malformed }
    if held.count + payload.count > Self.unitMaxBytes { return .tooLarge }
    if pieces + 1 > Self.piecesMax { return .tooManyPieces }
    return nil
  }

  /// Sequence numbers go round at 32 bits: the shorter way round tells which is newer.
  static func isNewer(_ seq: Int, than other: Int) -> Bool {
    let ahead = UInt32(truncatingIfNeeded: seq) &- UInt32(truncatingIfNeeded: other)
    return ahead != 0 && ahead < 0x8000_0000
  }
}
