import AVFoundation
import Foundation
import os

enum MicrophoneAccess {
  static func request() async -> Bool {
    await withCheckedContinuation { continuation in
      AVAudioApplication.requestRecordPermission { continuation.resume(returning: $0) }
    }
  }

  static var denied: Bool { AVAudioApplication.shared.recordPermission == .denied }

  /// The diagnostics probe's session: it also plays.
  static func activateRecordingSession() throws {
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.playAndRecord, mode: .default, options: [])
    try session.setActive(true)
  }

  /// Push-to-talk is half duplex: the watch only records while it talks, so the category is `.record`, which also
  /// silences the speaker for the time.
  static func activateTalkSession() throws {
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.record, mode: .default, options: [])
    try session.setActive(true)
  }

  static func deactivate() { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
}

/// The microphone as G.711 µ-law at 8 kHz mono: the engine runs at the hardware rate, `AVAudioConverter` resamples to
/// 16-bit 8 kHz, and `WatchMuLaw` encodes. Bytes are handed to `onBytes` on the audio thread's converter callback.
final class TalkCapture: @unchecked Sendable {
  private let log = Logger(subsystem: "watch", category: "talk")
  private let engine = AVAudioEngine()
  private let onBytes: @Sendable ([UInt8]) -> Void
  private let onInterrupted: @Sendable (String) -> Void
  private var running = false
  private var observers: [NSObjectProtocol] = []

  /// `onInterrupted` says why the capture can no longer be trusted (an interruption began, the route changed); the
  /// owner ends the talk through its normal path, which calls `stop()`.
  init(onBytes: @escaping @Sendable ([UInt8]) -> Void, onInterrupted: @escaping @Sendable (String) -> Void) {
    self.onBytes = onBytes
    self.onInterrupted = onInterrupted
  }

  enum Failure: Error { case noInput, noConverter }

  func start() throws {
    guard !running else { return }
    try MicrophoneAccess.activateTalkSession()
    let input = engine.inputNode
    let inputFormat = input.outputFormat(forBus: 0)
    guard inputFormat.sampleRate > 0, inputFormat.channelCount > 0 else {
      MicrophoneAccess.deactivate()
      throw Failure.noInput
    }
    guard
      let target = AVAudioFormat(
        commonFormat: .pcmFormatInt16, sampleRate: Double(WatchTalkWire.sampleRate), channels: 1, interleaved: true),
      let converter = AVAudioConverter(from: inputFormat, to: target)
    else {
      MicrophoneAccess.deactivate()
      throw Failure.noConverter
    }
    let emit = onBytes
    let ratio = target.sampleRate / inputFormat.sampleRate
    input.installTap(onBus: 0, bufferSize: 2048, format: inputFormat) { buffer, _ in
      let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 16
      guard let out = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: capacity) else { return }
      var delivered = false
      var failure: NSError?
      converter.convert(to: out, error: &failure) { _, status in
        if delivered {
          status.pointee = .noDataNow
          return nil
        }
        delivered = true
        status.pointee = .haveData
        return buffer
      }
      guard failure == nil, let samples = out.int16ChannelData, out.frameLength > 0 else { return }
      emit(WatchMuLaw.encode(Array(UnsafeBufferPointer(start: samples[0], count: Int(out.frameLength)))))
    }
    do {
      try engine.start()
    } catch {
      input.removeTap(onBus: 0)
      MicrophoneAccess.deactivate()
      throw error
    }
    running = true
    observe()
    log.notice("capture started at \(Int(inputFormat.sampleRate), privacy: .public) Hz")
  }

  private func observe() {
    let center = NotificationCenter.default
    let session = AVAudioSession.sharedInstance()
    let report = onInterrupted
    observers = [
      center.addObserver(forName: AVAudioSession.interruptionNotification, object: session, queue: nil) { note in
        let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
        guard raw.flatMap(AVAudioSession.InterruptionType.init(rawValue:)) == .began else { return }
        report("interruption")
      },
      // Our own `setCategory` posts a category change; only a device appearing or leaving is a different microphone.
      center.addObserver(forName: AVAudioSession.routeChangeNotification, object: session, queue: nil) { note in
        let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
        switch raw.flatMap(AVAudioSession.RouteChangeReason.init(rawValue:)) {
        case .newDeviceAvailable, .oldDeviceUnavailable: report("route change")
        default: break
        }
      },
    ]
  }

  func stop() {
    guard running else { return }
    running = false
    observers.forEach(NotificationCenter.default.removeObserver)
    observers = []
    engine.stop()
    engine.inputNode.removeTap(onBus: 0)
    MicrophoneAccess.deactivate()
  }
}
