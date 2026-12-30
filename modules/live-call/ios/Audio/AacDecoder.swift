import AVFAudio
import Foundation

#if canImport(LiveCallCore)
  import LiveCallCore
#endif

/// Raw AAC frames to samples of the format that is played: one converter decodes, changes the rate and folds the
/// channels into one. AAC-LC, which the rate and the channel count of the config describe in full.
final class AacDecoder {
  private let from: AVAudioFormat
  private let to: AVAudioFormat
  private let converter: AVAudioConverter
  private let capacity: AVAudioFrameCount

  init?(_ config: SoundConfig, to: AVAudioFormat) {
    var description = AudioStreamBasicDescription()
    description.mFormatID = kAudioFormatMPEG4AAC
    description.mSampleRate = Double(config.sampleRate)
    description.mChannelsPerFrame = UInt32(config.channels)
    description.mFramesPerPacket = 1024
    guard let from = AVAudioFormat(streamDescription: &description), let converter = AVAudioConverter(from: from, to: to)
    else { return nil }
    converter.downmix = true
    converter.primeMethod = .none
    self.from = from
    self.to = to
    self.converter = converter
    // Room for two packets of 2048 samples at the new rate.
    capacity = AVAudioFrameCount(4096 * max(1, to.sampleRate / Double(config.sampleRate))) + 1024
  }

  /// `nil`: not a frame, or nothing came out of it yet.
  func decode(_ frame: Data) -> AVAudioPCMBuffer? {
    guard !frame.isEmpty, let pcm = AVAudioPCMBuffer(pcmFormat: to, frameCapacity: capacity) else { return nil }
    let packet = AVAudioCompressedBuffer(format: from, packetCapacity: 1, maximumPacketSize: frame.count)
    frame.copyBytes(to: packet.data.assumingMemoryBound(to: UInt8.self), count: frame.count)
    packet.byteLength = UInt32(frame.count)
    packet.packetCount = 1
    packet.packetDescriptions?.pointee = AudioStreamPacketDescription(
      mStartOffset: 0, mVariableFramesInPacket: 0, mDataByteSize: UInt32(frame.count))
    var isGiven = false
    let status = converter.convert(to: pcm, error: nil) { _, state in
      state.pointee = isGiven ? .noDataNow : .haveData
      defer { isGiven = true }
      return isGiven ? nil : packet
    }
    return status == .error || pcm.frameLength == 0 ? nil : pcm
  }
}
