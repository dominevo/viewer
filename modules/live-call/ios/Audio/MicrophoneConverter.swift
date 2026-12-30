import AVFAudio

#if canImport(LiveCallCore)
  import LiveCallCore
#endif

/// What the microphone gives, as float mono at its own rate, to the 16 bit 8 kHz of a voice. It keeps its state from
/// one piece to the next.
struct MicrophoneConverter {
  private let from: AVAudioFormat
  private let to: AVAudioFormat
  private let converter: AVAudioConverter

  init?(sampleRate: Double) {
    guard let from = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 1),
      let to = AVAudioFormat(
        commonFormat: .pcmFormatInt16, sampleRate: Double(VoiceRate.samplesPerSecond), channels: 1, interleaved: true),
      let converter = AVAudioConverter(from: from, to: to)
    else { return nil }
    converter.primeMethod = .none
    self.from = from
    self.to = to
    self.converter = converter
  }

  mutating func convert(_ samples: [Float]) -> [Int16] {
    let capacity = AVAudioFrameCount(Double(samples.count) * to.sampleRate / from.sampleRate) + 64
    guard !samples.isEmpty, let input = AVAudioPCMBuffer(pcmFormat: from, frameCapacity: AVAudioFrameCount(samples.count)),
      let output = AVAudioPCMBuffer(pcmFormat: to, frameCapacity: capacity), let channel = input.floatChannelData?[0]
    else { return [] }
    input.frameLength = AVAudioFrameCount(samples.count)
    samples.withUnsafeBufferPointer { channel.update(from: $0.baseAddress!, count: samples.count) }
    var isGiven = false
    let status = converter.convert(to: output, error: nil) { _, state in
      state.pointee = isGiven ? .noDataNow : .haveData
      defer { isGiven = true }
      return isGiven ? nil : input
    }
    guard status != .error, let made = output.int16ChannelData?[0] else { return [] }
    return Array(UnsafeBufferPointer(start: made, count: Int(output.frameLength)))
  }
}

/// The pieces of a tap, whatever their rate: a converter for the rate they come at, built again when that changes.
struct TapVoice {
  private var rate = 0.0
  private var converter: MicrophoneConverter?

  mutating func convert(_ samples: [Float], rate next: Double) -> [Int16] {
    if converter == nil || rate != next {
      rate = next
      converter = MicrophoneConverter(sampleRate: next)
    }
    return converter?.convert(samples) ?? []
  }
}
