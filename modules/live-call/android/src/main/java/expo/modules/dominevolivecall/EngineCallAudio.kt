package expo.modules.dominevolivecall

import kotlin.math.max

/** Samples as a decoder gives them: 16 bit, the channels one beside the other. */
class Pcm(val samples: ShortArray, val sampleRate: Int, val channels: Int)

interface DecoderDevice {
  /** Gives the frame and takes what has come out so far. It may throw: the decoder is then done with. */
  fun decode(frame: ByteArray): List<Pcm>
  fun release()
}

interface PlayerDevice {
  /** Mono. It never waits: what does not fit is dropped. `false`: the player is dead. It may throw. */
  fun write(samples: ShortArray): Boolean
  fun release()
}

interface RecorderDevice {
  fun release()
}

/** What a recorder says, on any thread. */
sealed interface RecorderEvent {
  /** 16 bit mono at the recorder's rate. `ageMs`: how long ago the first sample was captured. */
  class Heard(val samples: ShortArray, val sampleRate: Int, val ageMs: Long) : RecorderEvent
  /** The system feeds silence in place of the microphone, or no longer does. */
  class Silenced(val isSilenced: Boolean) : RecorderEvent
  /** It gives nothing more. */
  data object Failed : RecorderEvent
}

/** The phone's audio, as far as a call needs it. `AndroidAudioDevices` is the real one, and a test has its own. */
interface AudioDevices {
  /** May the microphone be heard by this app now. Never assumed: without it the system may give silence only. */
  val mayRecord: Boolean
  /** `null`: the phone has no decoder for it. */
  fun decoder(config: SoundConfig): DecoderDevice?
  /** `null`: the phone refuses the rate. */
  fun player(sampleRate: Int): PlayerDevice?
  /** A recorder for a call's voice, with the echo canceller where there is one. `null`: it could not. */
  fun recorder(events: (RecorderEvent) -> Unit): RecorderDevice?
}

/**
 * How long ago the sample at `firstFrame` was captured. `stampNs` and `stampFrame`: the time the recorder gives for one
 * of its frames. Without it the piece is taken to be twice its length old, so that nothing of a mute gets through.
 */
internal fun captureAgeMs(
  nowNs: Long, stampNs: Long?, stampFrame: Long, firstFrame: Long, frames: Int, sampleRate: Int,
): Long {
  if (stampNs == null) return 2000L * frames / sampleRate
  val capturedNs = stampNs - (stampFrame - firstFrame) * 1_000_000_000L / sampleRate
  return max(0, (nowNs - capturedNs + 500_000L) / 1_000_000L)
}

/**
 * The one owner of both directions of a call's sound: the camera's AAC to the speaker or headset, and the microphone to
 * 8 kHz. A sound that cannot be played leaves the call without it; nothing is tried again and again.
 *
 * `post` brings what a recorder says to the call's thread. `route` hands the person's choice to whoever routes.
 */
class EngineCallAudio(
  private val devices: AudioDevices,
  private val post: (() -> Unit) -> Unit,
  private val route: (CallRoute) -> Unit,
) : CallAudio {
  private companion object {
    /** A player that dies, or a recorder that stops, is made again so often and no more. */
    const val REMAKE_MAX = 3
  }

  private var events: ((CallAudioEvent) -> Unit)? = null
  private var config: SoundConfig? = null
  private var decoder: DecoderDevice? = null
  private var player: PlayerDevice? = null
  private var playerRate = 0
  private var deadPlayers = 0
  /** This config cannot be heard on this phone. */
  private var isMute = false
  private var recorder: RecorderDevice? = null
  private var resampler: VoiceResampler? = null
  private var resamplerRate = 0
  private var deadRecorders = 0
  /** Counts every open and close of the microphone: what was heard before the last one is nobody's. */
  private var microphone = 0

  override fun start(events: (CallAudioEvent) -> Unit): Boolean {
    stop()
    this.events = events
    return true
  }

  override fun stop() {
    closeMicrophone()
    events = null
    dropDecoder()
    dropPlayer()
  }

  override fun sound(config: SoundConfig) {
    this.config = config
    dropDecoder()
    dropPlayer()
    isMute = false
    deadPlayers = 0
  }

  override fun play(frame: ByteArray): Boolean {
    if (events == null || isMute || frame.isEmpty()) return false
    val config = config ?: return false
    return try {
      val decoder = decoder ?: makeDecoder(config) ?: return false
      decoder.decode(frame).forEach(::write)
      !isMute
    } catch (_: RuntimeException) {
      silence()
      false
    }
  }

  override fun openMicrophone(opened: (MicrophoneStart) -> Unit) {
    if (recorder != null) return opened(MicrophoneStart.OPEN)
    if (events == null) return opened(MicrophoneStart.FAILED)
    if (!devices.mayRecord) return opened(MicrophoneStart.DENIED)
    if (deadRecorders >= REMAKE_MAX) return opened(MicrophoneStart.FAILED)
    microphone += 1
    val mine = microphone
    val made = try {
      devices.recorder { event -> post { if (microphone == mine) heard(event) } }
    } catch (_: SecurityException) {
      return opened(MicrophoneStart.DENIED)
    } catch (_: RuntimeException) {
      null
    }
    recorder = made
    opened(if (made == null) MicrophoneStart.FAILED else MicrophoneStart.OPEN)
  }

  override fun closeMicrophone() {
    microphone += 1
    val open = recorder ?: return
    recorder = null
    resampler = null
    quietly(open::release)
  }

  override fun setRoute(route: CallRoute) = this.route(route)

  private fun makeDecoder(config: SoundConfig): DecoderDevice? {
    val made = if (config.codecString.startsWith("mp4a.40.")) devices.decoder(config) else null
    if (made == null) isMute = true
    decoder = made
    return made
  }

  private fun write(pcm: Pcm) {
    if (isMute || pcm.channels < 1 || pcm.samples.isEmpty()) return
    if (pcm.sampleRate != playerRate) dropPlayer()
    val player = player ?: devices.player(pcm.sampleRate)?.also {
      player = it
      playerRate = pcm.sampleRate
    } ?: return silence()
    if (player.write(mono(pcm))) return
    dropPlayer()
    deadPlayers += 1
    if (deadPlayers >= REMAKE_MAX) silence()
  }

  private fun mono(pcm: Pcm): ShortArray {
    val channels = pcm.channels
    if (channels == 1) return pcm.samples
    return ShortArray(pcm.samples.size / channels) { frame ->
      var sum = 0
      for (channel in 0 until channels) sum += pcm.samples[frame * channels + channel]
      (sum / channels).toShort()
    }
  }

  private fun silence() {
    isMute = true
    dropDecoder()
    dropPlayer()
  }

  private fun heard(event: RecorderEvent) {
    if (recorder == null) return
    when (event) {
      is RecorderEvent.Silenced -> events?.invoke(CallAudioEvent.Silenced(event.isSilenced))
      is RecorderEvent.Failed -> {
        deadRecorders += 1
        closeMicrophone()
        events?.invoke(CallAudioEvent.Changed)
      }
      is RecorderEvent.Heard -> {
        if (resampler == null || resamplerRate != event.sampleRate) {
          resamplerRate = event.sampleRate
          resampler = VoiceResampler(event.sampleRate)
        }
        val voice = resampler?.add(event.samples) ?: return
        if (voice.isNotEmpty()) events?.invoke(CallAudioEvent.Microphone(voice, event.ageMs))
      }
    }
  }

  private fun dropDecoder() {
    decoder?.let { quietly(it::release) }
    decoder = null
  }

  private fun dropPlayer() {
    player?.let { quietly(it::release) }
    player = null
    playerRate = 0
  }

  /** A device that is already dead may throw when let go of. */
  private fun quietly(release: () -> Unit) {
    try {
      release()
    } catch (_: RuntimeException) {
    }
  }
}
