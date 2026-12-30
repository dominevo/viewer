package expo.modules.dominevolivecall

/**
 * The audio of one answered call, as far as its owner needs it. `EngineCallAudio` is the real one, and a test has its
 * own. Everything is called, and every answer and event comes, on the call's one thread.
 */
interface CallAudio {
  /** `false`: nothing can be played. No microphone is opened here. */
  fun start(events: (CallAudioEvent) -> Unit): Boolean
  /** Gives the microphone back too. */
  fun stop()
  /** What the next frames are decoded with. It is kept over `stop` and `start`. */
  fun sound(config: SoundConfig)
  /** One AAC frame whose moment has come. `false`: it was not taken, so nothing of it is heard. */
  fun play(frame: ByteArray): Boolean
  /** From here on `events` has what the microphone hears, until `closeMicrophone` or `stop`. */
  fun openMicrophone(opened: (MicrophoneStart) -> Unit)
  fun closeMicrophone()
  fun setRoute(route: CallRoute)
}

sealed interface CallAudioEvent {
  /** The hardware or the route changed: what runs no longer fits it. */
  data object Changed : CallAudioEvent

  /**
   * 16 bit, 8 kHz, mono, in pieces of any size. `ageMs`: how long ago the first sample was spoken, taken from the
   * capture time of the hardware and not from the arrival of the piece.
   */
  class Microphone(val samples: ShortArray, val ageMs: Long) : CallAudioEvent

  /** The system feeds silence in place of the microphone: another app has it, or a switch of the phone is off. */
  data class Silenced(val isSilenced: Boolean) : CallAudioEvent
}

enum class MicrophoneStart {
  OPEN,
  /** The person did not allow it, or the system lets this app not have it now. The call goes on, to listen. */
  DENIED,
  FAILED,
}

enum class CallRoute(val word: String) {
  /** A connected headset, else the speaker. */
  AUTOMATIC("automatic"),
  /** The speaker, also with a headset. */
  SPEAKER("speaker"),
}
