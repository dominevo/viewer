package expo.modules.dominevolivecall

import android.annotation.SuppressLint
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioRecordingConfiguration
import android.media.AudioTimestamp
import android.media.AudioTrack
import android.media.MediaCodec
import android.media.MediaFormat
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.os.Build
import android.os.SystemClock
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Executor

/**
 * The real audio of a call: `MediaCodec` for the camera's AAC, an `AudioTrack` and an `AudioRecord` that say they are a
 * voice call. It activates and routes nothing: that is the system's call layer. `mayRecord` is read at every open.
 */
class AndroidAudioDevices(private val canRecord: () -> Boolean) : AudioDevices {
  override val mayRecord: Boolean get() = canRecord()

  override fun decoder(config: SoundConfig): DecoderDevice? {
    val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, config.sampleRate, config.channels)
    format.setByteBuffer("csd-0", ByteBuffer.wrap(config.specificConfig))
    var codec: MediaCodec? = null
    return try {
      codec = MediaCodec.createDecoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
      codec.configure(format, null, null, 0)
      codec.start()
      Decoder(codec, config)
    } catch (_: Exception) {
      codec?.release()
      null
    }
  }

  private class Decoder(private val codec: MediaCodec, config: SoundConfig) : DecoderDevice {
    private var rate = config.sampleRate
    private var channels = config.channels
    private var timeUs = 0L
    private val info = MediaCodec.BufferInfo()

    override fun decode(frame: ByteArray): List<Pcm> {
      val input = codec.dequeueInputBuffer(WAIT_US)
      if (input >= 0) {
        val buffer = codec.getInputBuffer(input)
        if (buffer != null && frame.size <= buffer.capacity()) {
          buffer.clear()
          buffer.put(frame)
          // Only the order of the frames matters here.
          timeUs += 1
          codec.queueInputBuffer(input, 0, frame.size, timeUs, 0)
        } else {
          codec.queueInputBuffer(input, 0, 0, timeUs, 0)
        }
      }
      val made = mutableListOf<Pcm>()
      while (true) {
        val output = codec.dequeueOutputBuffer(info, WAIT_US)
        if (output == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          rate = codec.outputFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE)
          channels = codec.outputFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
          continue
        }
        if (output < 0) return made
        val buffer = codec.getOutputBuffer(output)
        if (buffer != null && info.size > 0) {
          buffer.position(info.offset)
          buffer.limit(info.offset + info.size)
          val shorts = buffer.order(ByteOrder.nativeOrder()).asShortBuffer()
          made.add(Pcm(ShortArray(shorts.remaining()).also { shorts.get(it) }, rate, channels))
        }
        codec.releaseOutputBuffer(output, false)
      }
    }

    override fun release() = codec.release()
  }

  override fun player(sampleRate: Int): PlayerDevice? {
    val least = AudioTrack.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
    if (least <= 0) return null
    var track: AudioTrack? = null
    return try {
      track = AudioTrack.Builder()
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build(),
        )
        .setAudioFormat(
          AudioFormat.Builder()
            .setSampleRate(sampleRate)
            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .build(),
        )
        // A fifth of a second, two bytes a sample.
        .setBufferSizeInBytes(maxOf(least * 2, sampleRate / 5 * 2))
        .setSessionId(AudioManager.AUDIO_SESSION_ID_GENERATE)
        .build()
      track.play()
      Player(track)
    } catch (_: RuntimeException) {
      track?.release()
      null
    }
  }

  private class Player(private val track: AudioTrack) : PlayerDevice {
    override fun write(samples: ShortArray): Boolean =
      track.write(samples, 0, samples.size, AudioTrack.WRITE_NON_BLOCKING) >= 0

    override fun release() = track.release()
  }

  override fun recorder(events: (RecorderEvent) -> Unit): RecorderDevice? {
    for (rate in RATES) {
      val record = open(rate) ?: continue
      return Recorder(record, rate, events).takeIf { it.begin() }
    }
    return null
  }

  @SuppressLint("MissingPermission")
  private fun open(rate: Int): AudioRecord? {
    val least = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    if (least <= 0) return null
    return try {
      val record = AudioRecord(
        MediaRecorder.AudioSource.VOICE_COMMUNICATION, rate, AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT, maxOf(least * 2, rate / 5 * 2),
      )
      if (record.state == AudioRecord.STATE_INITIALIZED) record else null.also { record.release() }
    } catch (_: IllegalArgumentException) {
      null
    }
  }

  /** One thread reads; it is the only one that touches the record after `begin`, and it lets go of it. */
  private class Recorder(
    private val record: AudioRecord, private val rate: Int, private val events: (RecorderEvent) -> Unit,
  ) : RecorderDevice {
    @Volatile
    private var isOver = false
    private var canceller: AcousticEchoCanceler? = null
    private var silencing: AudioManager.AudioRecordingCallback? = null

    fun begin(): Boolean {
      try {
        if (AcousticEchoCanceler.isAvailable()) {
          canceller = AcousticEchoCanceler.create(record.audioSessionId)?.apply { enabled = true }
        }
        watchSilence()
        record.startRecording()
      } catch (_: RuntimeException) {
        close()
        return false
      }
      if (record.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
        close()
        return false
      }
      Thread(::read, "live-call-microphone").start()
      return true
    }

    private fun watchSilence() {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
      val callback = object : AudioManager.AudioRecordingCallback() {
        override fun onRecordingConfigChanged(configs: MutableList<AudioRecordingConfiguration>) {
          val mine = configs.firstOrNull { it.clientAudioSessionId == record.audioSessionId } ?: return
          events(RecorderEvent.Silenced(mine.isClientSilenced))
        }
      }
      silencing = callback
      record.registerAudioRecordingCallback(Executor(Runnable::run), callback)
    }

    private fun read() {
      // 20 ms at a time.
      val piece = ShortArray(rate / 50)
      val stamp = AudioTimestamp()
      var framesRead = 0L
      while (!isOver) {
        val count = record.read(piece, 0, piece.size)
        if (count <= 0) {
          if (!isOver) events(RecorderEvent.Failed)
          break
        }
        val isStamped = record.getTimestamp(stamp, AudioTimestamp.TIMEBASE_BOOTTIME) == AudioRecord.SUCCESS
        val age = captureAgeMs(
          SystemClock.elapsedRealtimeNanos(), stamp.nanoTime.takeIf { isStamped }, stamp.framePosition,
          framesRead, count, rate,
        )
        framesRead += count
        if (!isOver) events(RecorderEvent.Heard(piece.copyOf(count), rate, age))
      }
      close()
    }

    /** The read returns once the record is stopped. */
    override fun release() {
      isOver = true
      try {
        record.stop()
      } catch (_: IllegalStateException) {
      }
    }

    private fun close() {
      silencing?.let { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) record.unregisterAudioRecordingCallback(it) }
      canceller?.release()
      record.release()
    }
  }

  private companion object {
    const val WAIT_US = 0L
    /** Twice the voice's rate first; 44100 is the one every phone has. */
    val RATES = listOf(16_000, 48_000, 44_100, 8_000)
  }
}
