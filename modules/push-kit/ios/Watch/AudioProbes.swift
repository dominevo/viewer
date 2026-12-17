import AVFoundation
import Foundation

/// The audio capabilities: Opus decode, mu-law encode from the microphone, voice processing.
enum AudioProbes {
  /// Decodes the bundled 48 kHz Opus tone (an invented 440 Hz sine) and reports whether the system can.
  static func opusDecode() -> ProbeResult {
    var result = ProbeResult(id: "audio-opus", title: "Opus 48 kHz decode", status: .running)
    guard let url = Bundle.main.url(forResource: "probe-tone-opus", withExtension: "caf") else {
      result.status = .fail
      result.error = "bundled tone missing"
      return result
    }
    var description = AudioStreamBasicDescription(
      mSampleRate: 48_000, mFormatID: kAudioFormatOpus, mFormatFlags: 0, mBytesPerPacket: 0, mFramesPerPacket: 960,
      mBytesPerFrame: 0, mChannelsPerFrame: 1, mBitsPerChannel: 0, mReserved: 0)
    let opusFormat = AVAudioFormat(streamDescription: &description)
    let pcm = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 48_000, channels: 1, interleaved: false)
    var converterCreated = false
    if let opusFormat, let pcm { converterCreated = AVAudioConverter(from: opusFormat, to: pcm) != nil }
    result.metrics.append(ProbeMetric(name: "kAudioFormatOpus converter", value: converterCreated ? "created" : "refused"))

    do {
      let file = try AVAudioFile(forReading: url, commonFormat: .pcmFormatFloat32, interleaved: false)
      let fileFormatID = (file.fileFormat.settings[AVFormatIDKey] as? NSNumber)?.uint32Value
      result.metrics.append(ProbeMetric(name: "file format is Opus", value: fileFormatID == kAudioFormatOpus ? "yes" : "no"))
      guard let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)) else {
        result.status = .fail
        result.error = "no buffer"
        return result
      }
      try file.read(into: buffer)
      var peak: Float = 0
      if let samples = buffer.floatChannelData?[0] {
        for index in 0..<Int(buffer.frameLength) { peak = max(peak, abs(samples[index])) }
      }
      result.metrics.append(ProbeMetric(name: "frames decoded", value: "\(buffer.frameLength)"))
      result.metrics.append(ProbeMetric(name: "peak amplitude", value: String(format: "%.2f", peak)))
      result.status = buffer.frameLength > 0 && peak > 0.05 ? .pass : .fail
      if result.status == .fail { result.error = "decoded silence" }
    } catch {
      result.status = converterCreated ? .fail : .unsupported
      result.error = ProbeText.describe(error)
    }
    return result
  }

  /// 3 s of microphone through AVAudioConverter to 8 kHz mu-law; reports the byte count (expected 24000).
  static func ulawEncode() async -> ProbeResult {
    var result = ProbeResult(id: "audio-ulaw", title: "Mic to mu-law 8 kHz, 3 s", status: .running)
    guard await MicrophoneAccess.request() else {
      result.status = .unsupported
      result.error = "microphone permission denied"
      return result
    }
    let engine = AVAudioEngine()
    do {
      try MicrophoneAccess.activateRecordingSession()
    } catch {
      result.status = .unsupported
      result.error = "audio session refused: " + ProbeText.describe(error)
      return result
    }
    defer { try? AVAudioSession.sharedInstance().setActive(false) }

    let input = engine.inputNode
    let inputFormat = input.outputFormat(forBus: 0)
    var ulaw = AudioStreamBasicDescription(
      mSampleRate: 8_000, mFormatID: kAudioFormatULaw, mFormatFlags: 0, mBytesPerPacket: 1, mFramesPerPacket: 1,
      mBytesPerFrame: 1, mChannelsPerFrame: 1, mBitsPerChannel: 8, mReserved: 0)
    guard inputFormat.sampleRate > 0, let target = AVAudioFormat(streamDescription: &ulaw),
      let converter = AVAudioConverter(from: inputFormat, to: target)
    else {
      result.status = .unsupported
      result.error = "no converter from \(inputFormat.sampleRate) Hz input to mu-law"
      return result
    }
    let collector = ByteCollector()
    input.installTap(onBus: 0, bufferSize: 4096, format: inputFormat) { buffer, _ in
      let capacity = AVAudioPacketCount(Double(buffer.frameLength) * 8_000 / inputFormat.sampleRate) + 16
      let out = AVAudioCompressedBuffer(format: target, packetCapacity: capacity, maximumPacketSize: 1)
      var delivered = false
      var conversionError: NSError?
      converter.convert(to: out, error: &conversionError) { _, status in
        if delivered {
          status.pointee = .noDataNow
          return nil
        }
        delivered = true
        status.pointee = .haveData
        return buffer
      }
      if let conversionError { collector.fail(conversionError) } else { collector.add(Int(out.byteLength)) }
    }
    do {
      try engine.start()
    } catch {
      input.removeTap(onBus: 0)
      result.status = .fail
      result.error = ProbeText.describe(error)
      return result
    }
    try? await Task.sleep(nanoseconds: 3_000_000_000)
    engine.stop()
    input.removeTap(onBus: 0)
    if Task.isCancelled {
      result.status = .fail
      result.error = "cancelled"
      return result
    }

    let snapshot = collector.snapshot()
    result.metrics = [
      ProbeMetric(name: "input rate Hz", value: String(format: "%.0f", inputFormat.sampleRate)),
      ProbeMetric(name: "mu-law bytes", value: "\(snapshot.bytes)"),
      ProbeMetric(name: "expected bytes", value: "24000"),
    ]
    result.error = snapshot.error
    result.status = snapshot.bytes > 20_000 && snapshot.error == nil ? .pass : .fail
    return result
  }

  /// Echo cancellation: the voice-processing unit on the input node. Reports whether it throws.
  static func voiceProcessing() async -> ProbeResult {
    var result = ProbeResult(id: "audio-vpio", title: "Voice processing (echo cancel)", status: .running)
    guard await MicrophoneAccess.request() else {
      result.status = .unsupported
      result.error = "microphone permission denied"
      return result
    }
    do {
      try MicrophoneAccess.activateRecordingSession()
    } catch {
      result.status = .unsupported
      result.error = "audio session refused: " + ProbeText.describe(error)
      return result
    }
    defer { try? AVAudioSession.sharedInstance().setActive(false) }
    let engine = AVAudioEngine()
    do {
      try engine.inputNode.setVoiceProcessingEnabled(true)
      result.metrics = [ProbeMetric(name: "isVoiceProcessingEnabled", value: engine.inputNode.isVoiceProcessingEnabled ? "true" : "false")]
      result.status = engine.inputNode.isVoiceProcessingEnabled ? .pass : .fail
    } catch {
      result.status = .unsupported
      result.error = ProbeText.describe(error)
    }
    return result
  }
}

/// Collects converted byte counts from the audio thread.
private final class ByteCollector: @unchecked Sendable {
  private let lock = NSLock()
  private var bytes = 0
  private var error: String?

  func add(_ count: Int) {
    lock.lock()
    bytes += count
    lock.unlock()
  }

  func fail(_ failure: NSError) {
    lock.lock()
    error = ProbeText.describe(failure)
    lock.unlock()
  }

  func snapshot() -> (bytes: Int, error: String?) {
    lock.lock()
    defer { lock.unlock() }
    return (bytes, error)
  }
}

enum MicrophoneAccess {
  static func request() async -> Bool {
    await withCheckedContinuation { continuation in
      AVAudioApplication.requestRecordPermission { continuation.resume(returning: $0) }
    }
  }

  static func activateRecordingSession() throws {
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.playAndRecord, mode: .default, options: [])
    try session.setActive(true)
  }
}
