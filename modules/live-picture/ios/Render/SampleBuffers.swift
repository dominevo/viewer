import CoreMedia
import Foundation

#if canImport(LiveCallCore)
  import LiveCallCore
#elseif canImport(DominevoLiveCall)
  import DominevoLiveCall
#endif
#if canImport(LivePictureCore)
  import LivePictureCore
#endif

/// The hub's bytes as the system's decoders take them. Nothing is converted: a picture travels with a u32 length before
/// each NAL, which is the layout a format description with `nalUnitHeaderLength` 4 names.
public enum PictureBuffers {
  static let msScale: CMTimeScale = 1000
  static let aacFramesPerPacket: UInt32 = 1024

  public static func time(ms: Int) -> CMTime { CMTime(value: CMTimeValue(ms), timescale: msScale) }

  /// `nil`: the system does not take these parameter sets.
  public static func format(_ config: PictureConfig) -> CMVideoFormatDescription? {
    let sets = config.parameterSets.map { [UInt8]($0) }
    var format: CMVideoFormatDescription?
    let status = withPointers(sets) { pointers, sizes -> OSStatus in
      switch config.codec {
      case .h264:
        return CMVideoFormatDescriptionCreateFromH264ParameterSets(
          allocator: nil, parameterSetCount: sets.count, parameterSetPointers: pointers, parameterSetSizes: sizes, nalUnitHeaderLength: 4,
          formatDescriptionOut: &format)
      case .h265:
        return CMVideoFormatDescriptionCreateFromHEVCParameterSets(
          allocator: nil, parameterSetCount: sets.count, parameterSetPointers: pointers, parameterSetSizes: sizes, nalUnitHeaderLength: 4,
          extensions: nil, formatDescriptionOut: &format)
      }
    }
    return status == noErr ? format : nil
  }

  /// One picture. `isShown` false: the decoder takes it and the screen does not.
  public static func picture(_ unit: PictureUnit, format: CMVideoFormatDescription, atMs: Int, isShown: Bool) -> CMSampleBuffer? {
    guard let block = block(unit.payload) else { return nil }
    var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: time(ms: atMs), decodeTimeStamp: .invalid)
    var size = unit.payload.count
    var sample: CMSampleBuffer?
    let status = CMSampleBufferCreateReady(
      allocator: nil, dataBuffer: block, formatDescription: format, sampleCount: 1, sampleTimingEntryCount: 1, sampleTimingArray: &timing,
      sampleSizeEntryCount: 1, sampleSizeArray: &size, sampleBufferOut: &sample)
    guard status == noErr, let sample, let all = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: true),
      CFArrayGetCount(all) > 0
    else { return nil }
    let attachments = unsafeBitCast(CFArrayGetValueAtIndex(all, 0), to: CFMutableDictionary.self)
    let yes = Unmanaged.passUnretained(kCFBooleanTrue).toOpaque()
    if !unit.isKeyframe { CFDictionarySetValue(attachments, Unmanaged.passUnretained(kCMSampleAttachmentKey_NotSync).toOpaque(), yes) }
    if !isShown { CFDictionarySetValue(attachments, Unmanaged.passUnretained(kCMSampleAttachmentKey_DoNotDisplay).toOpaque(), yes) }
    return sample
  }

  /// AAC-LC by its rate and channels, as the call's decoder names it.
  public static func soundFormat(_ config: SoundConfig) -> CMAudioFormatDescription? {
    var description = AudioStreamBasicDescription(
      mSampleRate: Double(config.sampleRate), mFormatID: kAudioFormatMPEG4AAC, mFormatFlags: 0, mBytesPerPacket: 0,
      mFramesPerPacket: aacFramesPerPacket, mBytesPerFrame: 0, mChannelsPerFrame: UInt32(config.channels), mBitsPerChannel: 0, mReserved: 0)
    var format: CMAudioFormatDescription?
    let status = CMAudioFormatDescriptionCreate(
      allocator: nil, asbd: &description, layoutSize: 0, layout: nil, magicCookieSize: 0, magicCookie: nil, extensions: nil,
      formatDescriptionOut: &format)
    return status == noErr ? format : nil
  }

  /// One AAC frame without a transport header.
  public static func sound(_ frame: Data, format: CMAudioFormatDescription, atMs: Int) -> CMSampleBuffer? {
    guard !frame.isEmpty, let block = block(frame) else { return nil }
    var packet = AudioStreamPacketDescription(mStartOffset: 0, mVariableFramesInPacket: 0, mDataByteSize: UInt32(frame.count))
    var sample: CMSampleBuffer?
    let status = CMAudioSampleBufferCreateReadyWithPacketDescriptions(
      allocator: nil, dataBuffer: block, formatDescription: format, sampleCount: 1, presentationTimeStamp: time(ms: atMs),
      packetDescriptions: &packet, sampleBufferOut: &sample)
    return status == noErr ? sample : nil
  }

  /// A copy the block owns: the carrier may reuse what it handed over.
  private static func block(_ data: Data) -> CMBlockBuffer? {
    var block: CMBlockBuffer?
    guard
      CMBlockBufferCreateWithMemoryBlock(
        allocator: nil, memoryBlock: nil, blockLength: data.count, blockAllocator: nil, customBlockSource: nil, offsetToData: 0,
        dataLength: data.count, flags: 0, blockBufferOut: &block) == noErr, let block
    else { return nil }
    let status = data.withUnsafeBytes { bytes -> OSStatus in
      guard let base = bytes.baseAddress else { return -1 }
      return CMBlockBufferReplaceDataBytes(with: base, blockBuffer: block, offsetIntoDestination: 0, dataLength: data.count)
    }
    return status == noErr ? block : nil
  }

  private static func withPointers(_ sets: [[UInt8]], _ body: ([UnsafePointer<UInt8>], [Int]) -> OSStatus) -> OSStatus {
    let copies = sets.map { set -> UnsafeMutablePointer<UInt8> in
      let copy = UnsafeMutablePointer<UInt8>.allocate(capacity: max(1, set.count))
      copy.update(from: set, count: set.count)
      return copy
    }
    defer { copies.forEach { $0.deallocate() } }
    return body(copies.map { UnsafePointer($0) }, sets.map(\.count))
  }
}
