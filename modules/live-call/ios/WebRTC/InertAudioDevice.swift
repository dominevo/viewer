import Foundation
import WebRTC

/// The audio device of a factory that only makes data channels. It opens nothing: not the audio session, not the
/// microphone, not the speaker. Without it libwebrtc would make its own, which sets the session of the app.
///
/// `initialize` says yes, because the library ends the process when a device refuses it. Everything that would sound or
/// listen says no, and is counted: with data channels alone nobody asks.
public final class InertAudioDevice: NSObject, RTCAudioDevice {
  private let lock = NSLock()
  private var count = 0

  /// How often the library asked it to play or to record.
  public var timesAsked: Int { lock.withLock { count } }

  public let deviceInputSampleRate = 48_000.0
  public let inputIOBufferDuration = 0.02
  public let inputNumberOfChannels = 1
  public let inputLatency = 0.0
  public let deviceOutputSampleRate = 48_000.0
  public let outputIOBufferDuration = 0.02
  public let outputNumberOfChannels = 1
  public let outputLatency = 0.0
  public private(set) var isInitialized = false
  public let isPlayoutInitialized = false
  public let isPlaying = false
  public let isRecordingInitialized = false
  public let isRecording = false

  /// The delegate is not kept: nobody will ask it for sound.
  public func initialize(with delegate: RTCAudioDeviceDelegate) -> Bool {
    isInitialized = true
    return true
  }

  public func terminateDevice() -> Bool {
    isInitialized = false
    return true
  }

  public func initializePlayout() -> Bool { refuse() }
  public func startPlayout() -> Bool { refuse() }
  public func stopPlayout() -> Bool { true }
  public func initializeRecording() -> Bool { refuse() }
  public func startRecording() -> Bool { refuse() }
  public func stopRecording() -> Bool { true }

  private func refuse() -> Bool {
    lock.withLock { count += 1 }
    return false
  }
}
