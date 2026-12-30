import Foundation

/// The audio of one answered call, as far as its owner needs it. `Audio/EngineCallAudio.swift` is the real one, and a
/// test has its own. Everything is called, and every answer and event comes, on the call's serial queue.
///
/// It owns no audio session: `start` is called with one that is already active.
public protocol CallAudio: AnyObject {
  /// `false`: nothing can be played. No tap is installed and no permission is asked here. The real one does enable
  /// voice processing here, unless the person has said no: it can only be done while the engine is stopped, and it
  /// concerns the input too.
  func start(_ events: @escaping (CallAudioEvent) -> Void) -> Bool
  /// Gives the microphone back too.
  func stop()
  /// What the next frames are decoded with. It is kept over `stop` and `start`.
  func sound(_ config: SoundConfig)
  /// One AAC frame whose moment has come. `false`: it was not taken, so nothing of it is heard.
  func play(_ frame: Data) -> Bool
  /// From here on `events` has what the microphone hears, until `closeMicrophone` or `stop`.
  func openMicrophone(_ opened: @escaping (MicrophoneStart) -> Void)
  func closeMicrophone()
  func setRoute(_ route: CallRoute)
}

public enum CallAudioEvent: Equatable, Sendable {
  /// The hardware or the route changed: what runs no longer fits it.
  case changed
  /// 16 bit, 8 kHz, mono, in pieces of any size. `ageMs`: how long ago the first sample was spoken, taken from the
  /// capture time of the hardware and not from the arrival of the piece.
  case microphone([Int16], ageMs: Int)
}

public enum MicrophoneStart: Equatable, Sendable {
  case open
  /// The person did not allow it. The call goes on, to listen.
  case denied
  case failed
}

public enum CallRoute: String, Equatable, Sendable {
  /// A connected headset, else the speaker.
  case automatic
  /// The speaker, also with a headset.
  case speaker
}
