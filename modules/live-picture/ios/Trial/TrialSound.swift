import AVFoundation
import Foundation

/// The sound of the generated camera: a steady tone as AAC, coded by the system's own encoder before the trial starts.
/// A tone has no quiet moment, so any silence that is measured at the output is a hole.
public struct TrialSound: Sendable {
  public let sampleRate: Int
  public let frames: [Data]
  public static let samplesPerFrame = 1024

  /// Of a frame, on the stream's own time.
  public func timeMs(_ index: Int) -> Int { index * Self.samplesPerFrame * 1000 / sampleRate }

  /// `nil`: this machine has no encoder for it. `level`: of the tone, 1 being the loudest; a quiet one is measured as well.
  public static func make(sampleRate: Int = 32_000, seconds: Int = 4, level: Float = 0.3) -> TrialSound? {
    guard
      let plain = AVAudioFormat(standardFormatWithSampleRate: Double(sampleRate), channels: 1),
      let coded = AVAudioFormat(settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: sampleRate, AVNumberOfChannelsKey: 1]),
      let encoder = AVAudioConverter(from: plain, to: coded)
    else { return nil }
    var at = 0
    var frames: [Data] = []
    // The first ones hold the encoder's own run-in, which is quiet.
    let runIn = 4
    while frames.count < runIn + seconds * sampleRate / samplesPerFrame {
      let packet = AVAudioCompressedBuffer(format: coded, packetCapacity: 1, maximumPacketSize: max(1, encoder.maximumOutputPacketSize))
      var failure: NSError?
      let status = encoder.convert(to: packet, error: &failure) { count, word in
        guard let pcm = AVAudioPCMBuffer(pcmFormat: plain, frameCapacity: count), let samples = pcm.floatChannelData else {
          word.pointee = .endOfStream
          return nil
        }
        pcm.frameLength = count
        for index in 0..<Int(count) { samples[0][index] = level * sinf(2 * .pi * 440 * Float(at + index) / Float(sampleRate)) }
        at += Int(count)
        word.pointee = .haveData
        return pcm
      }
      guard status == .haveData, failure == nil, packet.byteLength > 0 else { return nil }
      frames.append(Data(bytes: packet.data, count: Int(packet.byteLength)))
    }
    return TrialSound(sampleRate: sampleRate, frames: Array(frames.dropFirst(runIn)))
  }

  /// The message a hub sends before the first frame.
  public var config: Data {
    let codec = Array("mp4a.40.2".utf8)
    let rates = [96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050, 16_000, 12_000, 11_025, 8_000]
    let index = rates.firstIndex(of: sampleRate) ?? 5
    // AAC-LC, the index of the rate, one channel.
    let specific: [UInt8] = [UInt8(0x10 | (index >> 1)), UInt8((index & 1) << 7 | 0x08)]
    var bytes: [UInt8] = [1, 1, UInt8(codec.count), UInt8(specific.count)]
    TrialWire.put(&bytes, sampleRate, 4)
    return Data(bytes + codec + specific)
  }
}
