import CoreMedia
import CoreVideo
import Foundation
import VideoToolbox

#if canImport(LivePictureCore)
  import LivePictureCore
#endif

/// A generated camera: a bar that moves over a grey field, coded by the system's own encoder before the trial starts,
/// so that the trial measures the player and not the encoder. No file and no network.
public struct TrialFootage: Sendable {
  public struct Picture: Sendable {
    public let isKeyframe: Bool
    public let payload: Data
  }

  public let config: PictureConfig
  public let pictures: [Picture]
  public let framesPerSecond: Int

  /// `nil`: this machine has no encoder for that codec.
  public static func make(codec: PictureCodec, width: Int = 1280, height: Int = 720, framesPerSecond: Int = 20, seconds: Int = 4, keyframeEvery: Int = 40) -> TrialFootage? {
    var session: VTCompressionSession?
    let type = codec == .h264 ? kCMVideoCodecType_H264 : kCMVideoCodecType_HEVC
    guard
      VTCompressionSessionCreate(
        allocator: nil, width: Int32(width), height: Int32(height), codecType: type, encoderSpecification: nil, imageBufferAttributes: nil,
        compressedDataAllocator: nil, outputCallback: nil, refcon: nil, compressionSessionOut: &session) == noErr, let session
    else { return nil }
    defer { VTCompressionSessionInvalidate(session) }
    VTSessionSetProperty(session, key: kVTCompressionPropertyKey_RealTime, value: kCFBooleanTrue)
    VTSessionSetProperty(session, key: kVTCompressionPropertyKey_AllowFrameReordering, value: kCFBooleanFalse)
    VTSessionSetProperty(session, key: kVTCompressionPropertyKey_MaxKeyFrameInterval, value: keyframeEvery as CFNumber)
    VTSessionSetProperty(session, key: kVTCompressionPropertyKey_AverageBitRate, value: 2_000_000 as CFNumber)
    let collected = Collected()
    for index in 0..<(framesPerSecond * seconds) {
      guard let image = frame(index, width: width, height: height) else { return nil }
      let time = CMTime(value: CMTimeValue(index), timescale: CMTimeScale(framesPerSecond))
      VTCompressionSessionEncodeFrame(session, imageBuffer: image, presentationTimeStamp: time, duration: .invalid, frameProperties: nil, infoFlagsOut: nil) {
        status, _, sample in
        guard status == noErr, let sample else { return }
        collected.take(sample, codec: codec, width: width, height: height)
      }
    }
    VTCompressionSessionCompleteFrames(session, untilPresentationTimeStamp: .invalid)
    guard let config = collected.config, !collected.pictures.isEmpty, collected.pictures[0].isKeyframe else { return nil }
    return TrialFootage(config: config, pictures: collected.pictures, framesPerSecond: framesPerSecond)
  }

  private final class Collected: @unchecked Sendable {
    private let lock = NSLock()
    var config: PictureConfig?
    var pictures: [Picture] = []

    func take(_ sample: CMSampleBuffer, codec: PictureCodec, width: Int, height: Int) {
      guard let block = CMSampleBufferGetDataBuffer(sample), let format = CMSampleBufferGetFormatDescription(sample) else { return }
      var data = Data(count: CMBlockBufferGetDataLength(block))
      let count = data.count
      let copied = data.withUnsafeMutableBytes { CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: count, destination: $0.baseAddress!) }
      guard copied == noErr else { return }
      let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[CFString: Any]]
      let isKeyframe = !(attachments?.first?[kCMSampleAttachmentKey_NotSync] as? Bool ?? false)
      lock.lock()
      defer { lock.unlock() }
      if config == nil {
        let sets = TrialFootage.parameterSets(format, codec: codec)
        let name = codec == .h264 ? "avc1.4d001f" : "hvc1.1.6.L93.B0"
        config = PictureConfig(codec: codec, width: width, height: height, codecString: name, parameterSets: sets)
      }
      pictures.append(Picture(isKeyframe: isKeyframe, payload: data))
    }
  }

  static func parameterSets(_ format: CMFormatDescription, codec: PictureCodec) -> [Data] {
    var count = 0
    var sets: [Data] = []
    var index = 0
    repeat {
      var pointer: UnsafePointer<UInt8>?
      var size = 0
      let status =
        codec == .h264
        ? CMVideoFormatDescriptionGetH264ParameterSetAtIndex(format, parameterSetIndex: index, parameterSetPointerOut: &pointer, parameterSetSizeOut: &size, parameterSetCountOut: &count, nalUnitHeaderLengthOut: nil)
        : CMVideoFormatDescriptionGetHEVCParameterSetAtIndex(format, parameterSetIndex: index, parameterSetPointerOut: &pointer, parameterSetSizeOut: &size, parameterSetCountOut: &count, nalUnitHeaderLengthOut: nil)
      guard status == noErr, let pointer else { break }
      sets.append(Data(bytes: pointer, count: size))
      index += 1
    } while index < count
    return sets
  }

  private static func frame(_ index: Int, width: Int, height: Int) -> CVPixelBuffer? {
    var buffer: CVPixelBuffer?
    let attributes = [kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary] as CFDictionary
    guard CVPixelBufferCreate(nil, width, height, kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange, attributes, &buffer) == kCVReturnSuccess, let buffer
    else { return nil }
    CVPixelBufferLockBaseAddress(buffer, [])
    defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
    if let luma = CVPixelBufferGetBaseAddressOfPlane(buffer, 0) {
      let stride = CVPixelBufferGetBytesPerRowOfPlane(buffer, 0)
      memset(luma, 90, stride * height)
      let bar = (index * 16) % max(1, width - 64)
      for row in 0..<height { memset(luma + row * stride + bar, 235, 64) }
    }
    if let chroma = CVPixelBufferGetBaseAddressOfPlane(buffer, 1) {
      memset(chroma, 128, CVPixelBufferGetBytesPerRowOfPlane(buffer, 1) * (height / 2))
    }
    return buffer
  }
}
