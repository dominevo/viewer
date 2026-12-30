#if os(iOS)
  import AVFAudio

  /// How the shared audio session has to be for a call. It does not activate it: after an answer the system does, and
  /// says so.
  public enum CallAudioSession {
    public static func prepare() throws {
      // With a headset connected the system takes it; `defaultToSpeaker` is for when there is none.
      try AVAudioSession.sharedInstance().setCategory(
        .playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP, .defaultToSpeaker])
    }
  }
#endif
