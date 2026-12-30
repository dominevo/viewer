import AVFAudio
import XCTest

@testable import LiveCallAudio
import LiveCallCore

/// The real engine in manual rendering mode: no speaker and no microphone of this machine is opened. Voice processing
/// cannot run in that mode, so nothing here says anything about echo.
final class AudioTests: XCTestCase {
  private static let outputRate = 48_000.0
  private let queue = DispatchQueue(label: "live-call.audio-test")
  private let access = FakeAccess()

  func testAacFramesAreHeardAtTheirPitchAndLength() throws {
    for (rate, channels) in [(16_000, 1), (16_000, 2), (32_000, 1), (32_000, 2), (48_000, 1), (48_000, 2)] {
      let audio = makeAudio()
      XCTAssertTrue(queue.sync { audio.start { _ in } })
      let aac = try Aac(rate: rate, channels: channels, hz: 1000, packets: rate / 1024)
      queue.sync { audio.sound(aac.config) }
      let heard = try play(aac, on: audio)
      let seconds = Double(aac.packets.count * 1024) / Double(rate)
      XCTAssertEqual(Double(heard.count) / Self.outputRate, seconds, accuracy: 0.01, "\(rate) \(channels)")
      XCTAssertEqual(Self.pitch(Array(heard[9600..<33_600])), 1000, accuracy: 10, "\(rate) \(channels)")
      XCTAssertGreaterThan(Self.loudness(Array(heard[9600..<33_600])), 0.1, "\(rate) \(channels)")
      queue.sync { audio.stop() }
    }
  }

  func testANewConfigInTheMiddleOfTheCallIsPlayedAtItsOwnRate() throws {
    let audio = makeAudio()
    XCTAssertTrue(queue.sync { audio.start { _ in } })
    for (rate, channels, hz) in [(32_000, 1, 1000.0), (16_000, 2, 500.0), (48_000, 1, 2000.0)] {
      let aac = try Aac(rate: rate, channels: channels, hz: hz, packets: rate / 1024)
      queue.sync { audio.sound(aac.config) }
      let heard = try play(aac, on: audio)
      XCTAssertEqual(Self.pitch(Array(heard[9600..<33_600])), hz, accuracy: hz / 100, "\(rate)")
    }
    queue.sync { audio.stop() }
  }

  func testTheConfigIsKeptOverAStopAndAStart() throws {
    let audio = makeAudio()
    let aac = try Aac(rate: 32_000, channels: 1, hz: 1000, packets: 30)
    queue.sync { audio.sound(aac.config) }
    XCTAssertTrue(queue.sync { audio.start { _ in } })
    queue.sync { audio.stop() }
    XCTAssertTrue(queue.sync { audio.start { _ in } })
    XCTAssertGreaterThan(Self.loudness(try play(aac, on: audio)), 0.1)
    queue.sync { audio.stop() }
  }

  func testNothingIsPlayedWithoutAStartAndBrokenBytesDoNoHarm() throws {
    let audio = makeAudio()
    let aac = try Aac(rate: 32_000, channels: 1, hz: 1000, packets: 4)
    queue.sync {
      audio.sound(aac.config)
      audio.play(aac.packets[0])
      XCTAssertTrue(audio.start { _ in })
      XCTAssertFalse(audio.play(Data()))
      XCTAssertFalse(audio.play(aac.packets[0].prefix(0)))
      audio.play(Data([1, 2, 3]))
      audio.stop()
      audio.stop()
      XCTAssertFalse(audio.play(aac.packets[0]))
    }
  }

  func testTheMicrophoneBecomesSixteenBitAtEightKilohertz() throws {
    for rate in [16_000.0, 24_000, 44_100, 48_000] {
      var converter = try XCTUnwrap(MicrophoneConverter(sampleRate: rate))
      let piece = Int(rate / 50)
      var out: [Int16] = []
      for index in 0..<50 {
        out += converter.convert((0..<piece).map { Float(0.5 * sin(2 * .pi * 600 * Double(index * piece + $0) / rate)) })
      }
      XCTAssertEqual(out.count, 8000, accuracy: 80, "\(rate)")
      let middle = out[800..<7200].map { Float($0) / 32_768 }
      XCTAssertEqual(Self.pitch(middle, rate: 8000), 600, accuracy: 6, "\(rate)")
      XCTAssertEqual(Self.loudness(middle), 0.354, accuracy: 0.02, "\(rate)")
    }
  }

  func testTheTapExistsFromTheFirstOpenToTheCloseAndGivesEightKilohertz() throws {
    let format = try XCTUnwrap(AVAudioFormat(standardFormatWithSampleRate: Self.outputRate, channels: 1))
    let feed = Feed(format: format, hz: 600)
    let audio = EngineCallAudio(
      queue: queue, mode: .manual(output: format, input: feed.block), access: access.law)
    var heard: [Int16] = []
    XCTAssertTrue(queue.sync { audio.start { if case .microphone(let samples, _) = $0 { heard += samples } } })
    XCTAssertFalse(queue.sync { audio.hasTap })
    var result: MicrophoneStart?
    queue.sync { audio.openMicrophone { result = $0 } }
    XCTAssertEqual(queue.sync { result }, .open)
    XCTAssertTrue(queue.sync { audio.hasTap })
    try render(audio, seconds: 1)
    queue.sync {}
    XCTAssertGreaterThan(queue.sync { heard.count }, 6000)
    XCTAssertEqual(Self.pitch(queue.sync { heard[800..<5600].map { Float($0) / 32_768 } }, rate: 8000), 600, accuracy: 6)
    queue.sync { audio.closeMicrophone() }
    XCTAssertFalse(queue.sync { audio.hasTap })
    let before = queue.sync { heard.count }
    try render(audio, seconds: 0.5)
    queue.sync {}
    XCTAssertEqual(queue.sync { heard.count }, before)
    queue.sync { audio.openMicrophone { _ in } }
    queue.sync { audio.stop() }
    XCTAssertFalse(queue.sync { audio.hasTap })
  }

  func testWithoutPermissionItStillPlaysAndSaysDenied() throws {
    access.status = .denied
    let audio = makeAudio()
    XCTAssertTrue(queue.sync { audio.start { _ in } })
    var result: MicrophoneStart?
    queue.sync { audio.openMicrophone { result = $0 } }
    XCTAssertEqual(queue.sync { result }, .denied)
    XCTAssertFalse(queue.sync { audio.hasTap })
    let aac = try Aac(rate: 32_000, channels: 1, hz: 1000, packets: 30)
    queue.sync { audio.sound(aac.config) }
    XCTAssertGreaterThan(Self.loudness(try play(aac, on: audio)), 0.1)
    queue.sync { audio.stop() }
  }

  func testAPermissionStillToBeAskedIsAsked() {
    access.status = .undetermined
    let audio = makeAudio()
    XCTAssertTrue(queue.sync { audio.start { _ in } })
    var result: MicrophoneStart?
    queue.sync { audio.openMicrophone { result = $0 } }
    XCTAssertNil(queue.sync { result })
    access.answer?(false)
    XCTAssertEqual(queue.sync { result }, .denied)
    queue.sync { audio.stop() }
  }

  func testAnAnswerAfterTheMicrophoneWasClosedOpensNothing() {
    access.status = .undetermined
    let audio = makeAudio()
    XCTAssertTrue(queue.sync { audio.start { _ in } })
    var result: MicrophoneStart?
    queue.sync { audio.openMicrophone { result = $0 } }
    queue.sync { audio.closeMicrophone() }
    access.answer?(true)
    XCTAssertNil(queue.sync { result })
    XCTAssertFalse(queue.sync { audio.hasTap })
    queue.sync { audio.stop() }
  }

  func testAChangeOfTheEngineIsSaidOnlyWhenWhatRunsNoLongerFits() throws {
    let audio = makeAudio()
    var changes = 0
    XCTAssertTrue(queue.sync { audio.start { if $0 == .changed { changes += 1 } } })
    let engine = try XCTUnwrap(queue.sync { audio.engine })
    NotificationCenter.default.post(name: .AVAudioEngineConfigurationChange, object: engine)
    queue.sync {}
    XCTAssertEqual(queue.sync { changes }, 0)
    queue.sync { engine.stop() }
    NotificationCenter.default.post(name: .AVAudioEngineConfigurationChange, object: engine)
    queue.sync {}
    XCTAssertEqual(queue.sync { changes }, 1)
    queue.sync { audio.stop() }
    NotificationCenter.default.post(name: .AVAudioEngineConfigurationChange, object: engine)
    queue.sync {}
    XCTAssertEqual(queue.sync { changes }, 1)
  }

  func testAnInputThatNoLongerFitsTheHardwareGetsNoTapAndIsSaidAsAChange() throws {
    var system = AudioSystem.real
    system.inputRate = { _ in 16_000 }
    let audio = try makeFedAudio(system: system)
    var changes = 0
    XCTAssertTrue(queue.sync { audio.start { if $0 == .changed { changes += 1 } } })
    var result: MicrophoneStart?
    queue.sync { audio.openMicrophone { result = $0 } }
    XCTAssertEqual(queue.sync { result }, .failed)
    XCTAssertFalse(queue.sync { audio.hasTap })
    XCTAssertEqual(queue.sync { changes }, 1)
    queue.sync { audio.stop() }
  }

  func testTheConverterFollowsTheRateOfThePieces() {
    var voice = TapVoice()
    var counts: [Int] = []
    for rate in [48_000.0, 16_000, 48_000] {
      var out = 0
      for _ in 0..<10 { out += voice.convert([Float](repeating: 0.1, count: Int(rate / 10)), rate: rate).count }
      counts.append(out)
    }
    // The converter holds back some 11 ms of its first piece.
    for count in counts { XCTAssertEqual(count, 8000, accuracy: 120, "\(counts)") }
  }

  func testTheTapAsksForTheShortestPieceTheSystemSupports() {
    XCTAssertEqual(EngineCallAudio.tapFrames(rate: 48_000), 4800)
    XCTAssertEqual(EngineCallAudio.tapFrames(rate: 16_000), 1600)
  }

  func testTheAgeOfAPieceComesFromItsCaptureTime() {
    XCTAssertEqual(EngineCallAudio.ageMs(capturedAt: 10, now: 10.25, frames: 4800, rate: 48_000), 250)
    // No capture time: it is taken for older than it can be, so that nothing of a mute gets through.
    XCTAssertEqual(EngineCallAudio.ageMs(capturedAt: nil, now: 10, frames: 4800, rate: 48_000), 200)
  }

  func testASecondOpenKeepsTheTapThatIsThere() throws {
    let audio = try makeFedAudio()
    var heard = 0
    XCTAssertTrue(queue.sync { audio.start { if case .microphone(let samples, _) = $0 { heard += samples.count } } })
    var results: [MicrophoneStart] = []
    queue.sync { audio.openMicrophone { results.append($0) } }
    queue.sync { audio.openMicrophone { results.append($0) } }
    XCTAssertEqual(queue.sync { results }, [.open, .open])
    try render(audio, seconds: 1)
    queue.sync {}
    XCTAssertGreaterThan(queue.sync { heard }, 6000)
    queue.sync { audio.stop() }
  }

  func testAnAudioThatIsDroppedStopsItsEngineAndRemovesItsTap() throws {
    var removed = 0
    var system = AudioSystem.real
    system.removeTap = { removed += 1; $0.removeTap(onBus: 0) }
    var audio: EngineCallAudio? = try makeFedAudio(system: system)
    XCTAssertTrue(queue.sync { audio!.start { _ in } })
    queue.sync { audio!.openMicrophone { _ in } }
    let engine = try XCTUnwrap(queue.sync { audio!.engine })
    queue.sync {}
    weak let released = audio
    audio = nil
    XCTAssertNil(released)
    XCTAssertEqual(removed, 1)
    XCTAssertFalse(engine.isRunning)
  }

  func testAResetOfTheMediaServicesIsSaidAsAChange() throws {
    var system = AudioSystem.real
    system.resetName = Notification.Name("live-call.test-reset")
    let audio = try makeFedAudio(system: system)
    var changes = 0
    XCTAssertTrue(queue.sync { audio.start { if $0 == .changed { changes += 1 } } })
    NotificationCenter.default.post(name: system.resetName!, object: nil)
    queue.sync {}
    XCTAssertEqual(queue.sync { changes }, 1)
    queue.sync { audio.stop() }
    NotificationCenter.default.post(name: system.resetName!, object: nil)
    queue.sync {}
    XCTAssertEqual(queue.sync { changes }, 1)
  }

  // MARK: -

  private func makeFedAudio(system: AudioSystem = .real) throws -> EngineCallAudio {
    let format = try XCTUnwrap(AVAudioFormat(standardFormatWithSampleRate: Self.outputRate, channels: 1))
    let feed = Feed(format: format, hz: 600)
    return EngineCallAudio(queue: queue, mode: .manual(output: format, input: feed.block), access: access.law, system: system)
  }

  private func makeAudio() -> EngineCallAudio {
    let format = AVAudioFormat(standardFormatWithSampleRate: Self.outputRate, channels: 1)!
    return EngineCallAudio(queue: queue, mode: .manual(output: format, input: nil), access: access.law)
  }

  /// Every frame is handed over, and then the engine gives what they last. The player takes a buffer on a thread of its
  /// own: rendering right after one hand-over could run ahead of it.
  private func play(_ aac: Aac, on audio: EngineCallAudio) throws -> [Float] {
    queue.sync { aac.packets.forEach { audio.play($0) } }
    Thread.sleep(forTimeInterval: 0.05)
    return try render(audio, frames: aac.packets.count * 1024 * Int(Self.outputRate) / aac.config.sampleRate)
  }

  @discardableResult
  private func render(_ audio: EngineCallAudio, seconds: Double) throws -> [Float] {
    try render(audio, frames: Int(seconds * Self.outputRate))
  }

  private func render(_ audio: EngineCallAudio, frames: Int) throws -> [Float] {
    try queue.sync {
      let engine = try XCTUnwrap(audio.engine)
      let buffer = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: engine.manualRenderingFormat, frameCapacity: 4096))
      var out: [Float] = []
      while out.count < frames {
        let status = try engine.renderOffline(AVAudioFrameCount(min(512, frames - out.count)), to: buffer)
        XCTAssertEqual(status, .success)
        out += UnsafeBufferPointer(start: buffer.floatChannelData![0], count: Int(buffer.frameLength))
      }
      return out
    }
  }

  private static func pitch(_ samples: [Float], rate: Double = outputRate) -> Double {
    let rising = samples.indices.dropFirst().filter { samples[$0 - 1] < 0 && samples[$0] >= 0 }
    guard let first = rising.first, let last = rising.last, last > first else { return 0 }
    return Double(rising.count - 1) * rate / Double(last - first)
  }

  private static func loudness(_ samples: [Float]) -> Double {
    (samples.reduce(0) { $0 + Double($1 * $1) } / Double(max(1, samples.count))).squareRoot()
  }
}

private final class FakeAccess {
  var status = MicrophoneAccess.granted
  var answer: ((Bool) -> Void)?

  var law: MicrophoneLaw { MicrophoneLaw(status: { self.status }, ask: { self.answer = $0 }) }
}

/// A tone as the input of the engine in manual rendering.
private final class Feed {
  private let buffer: AVAudioPCMBuffer
  private var spoken = 0
  private let hz: Double

  init(format: AVAudioFormat, hz: Double) {
    buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 8192)!
    self.hz = hz
  }

  var block: AVAudioIONodeInputBlock {
    { [self] frames in
      buffer.frameLength = frames
      for index in 0..<Int(frames) {
        buffer.floatChannelData![0][index] = Float(0.5 * sin(2 * .pi * hz * Double(spoken + index) / buffer.format.sampleRate))
      }
      spoken += Int(frames)
      return buffer.audioBufferList
    }
  }
}

/// Real AAC-LC of a tone, made by the system's encoder.
private struct Aac {
  let packets: [Data]
  let config: SoundConfig

  init(rate: Int, channels: Int, hz: Double, packets count: Int) throws {
    let from = try XCTUnwrap(AVAudioFormat(standardFormatWithSampleRate: Double(rate), channels: AVAudioChannelCount(channels)))
    var description = AudioStreamBasicDescription()
    description.mFormatID = kAudioFormatMPEG4AAC
    description.mSampleRate = Double(rate)
    description.mChannelsPerFrame = UInt32(channels)
    description.mFramesPerPacket = 1024
    let to = try XCTUnwrap(AVAudioFormat(streamDescription: &description))
    let converter = try XCTUnwrap(AVAudioConverter(from: from, to: to))
    let pcm = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: from, frameCapacity: AVAudioFrameCount(1024 * (count + 4))))
    pcm.frameLength = pcm.frameCapacity
    for channel in 0..<channels {
      for index in 0..<Int(pcm.frameLength) {
        pcm.floatChannelData![channel][index] = Float(0.5 * sin(2 * .pi * hz * Double(index) / Double(rate)))
      }
    }
    var made: [Data] = []
    var isGiven = false
    while made.count < count {
      let out = AVAudioCompressedBuffer(format: to, packetCapacity: 1, maximumPacketSize: converter.maximumOutputPacketSize)
      let status = converter.convert(to: out, error: nil) { _, state in
        state.pointee = isGiven ? .endOfStream : .haveData
        defer { isGiven = true }
        return isGiven ? nil : pcm
      }
      XCTAssertEqual(status, .haveData)
      made.append(Data(bytes: out.data, count: Int(out.byteLength)))
    }
    packets = made
    let index = try XCTUnwrap([16_000: 8, 32_000: 5, 48_000: 3][rate])
    let specific = (2 << 11) | (index << 7) | (channels << 3)
    let codec = Array("mp4a.40.2".utf8)
    var payload: [UInt8] = [1, UInt8(channels), UInt8(codec.count), 2]
    payload += [0, 0, UInt8(rate >> 8 & 0xff), UInt8(rate & 0xff)] + codec + [UInt8(specific >> 8), UInt8(specific & 0xff)]
    config = try SoundConfig.read(Data(payload)).get()
  }
}
