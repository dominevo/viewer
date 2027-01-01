import Foundation

public enum GateStep: Equatable, Sendable {
  /// A new decoder, before the picture that follows.
  case configure(PictureConfig)
  case decode(PictureUnit)
}

/// Why a picture was not given to the decoder.
public enum GateDrop: String, Error, Equatable, Sendable {
  case waitsForKeyframe = "waits-for-keyframe"
  /// No config of its epoch came.
  case noConfig = "no-config"
  case oldRun = "old-run"
  case malformed
}

/// Decides what the decoder is given. It gets a config only at a keyframe, and only one that is not what it has; after
/// a start, a new run, a jump or a lost decoder nothing passes before a keyframe.
public struct PictureGate: Sendable {
  /// What the decoder has.
  public private(set) var given: PictureConfig?
  private var arrived: PictureConfig?
  private var arrivedEpoch: Int?
  /// The epochs whose config is, byte for byte, what the decoder has.
  private var decodable: Set<Int> = []
  private var run: Int?
  public private(set) var needsKeyframe = true

  public init() {}

  public mutating func config(_ config: PictureConfig, epoch: Int) {
    arrived = config
    arrivedEpoch = epoch
    if config == given { decodable.insert(epoch) }
  }

  public mutating func unit(_ unit: PictureUnit) -> Result<[GateStep], GateDrop> {
    if let run, unit.run != run {
      // Runs go round at 16 bits.
      let ahead = UInt16(truncatingIfNeeded: unit.run) &- UInt16(truncatingIfNeeded: run)
      guard ahead < 0x8000 else { return .failure(.oldRun) }
      needsKeyframe = true
    }
    run = unit.run
    if unit.isAfterJump { needsKeyframe = true }
    guard PictureUnit.isWellFormed(unit.payload) else {
      needsKeyframe = true
      return .failure(.malformed)
    }
    guard unit.isKeyframe else {
      guard !needsKeyframe else { return .failure(.waitsForKeyframe) }
      // A picture of another config than the decoder's cannot be decoded with it.
      guard decodable.contains(unit.epoch) else {
        needsKeyframe = true
        return .failure(.waitsForKeyframe)
      }
      return .success([.decode(unit)])
    }
    guard let arrived, arrivedEpoch == unit.epoch else {
      needsKeyframe = true
      return .failure(.noConfig)
    }
    needsKeyframe = false
    guard arrived != given else { return .success([.decode(unit)]) }
    given = arrived
    decodable = [unit.epoch]
    return .success([.configure(arrived), .decode(unit)])
  }

  /// The decoder is gone or broke: it is built again at the next keyframe.
  public mutating func decoderLost() {
    given = nil
    decodable = []
    needsKeyframe = true
  }
}
