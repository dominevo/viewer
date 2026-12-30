package expo.modules.dominevolivecall

/** What a binary message is. A code that is not here belongs to a later version, and the message is skipped. */
enum class MediaKind(val code: Int, internal val maxBytes: Int, internal val travelsInPieces: Boolean = false) {
  VIDEO_CONFIG(1, 32 * 1024),
  VIDEO_UNIT(2, PIECE_BYTES, travelsInPieces = true),
  AUDIO_CONFIG(3, 1024),
  AUDIO_FRAME(4, 8 * 1024),
  STILL(5, PIECE_BYTES, travelsInPieces = true),
  VOICE(6, 4 * 1024),
}

/** The largest payload of one message on the carrier: what is larger travels in pieces. */
private const val PIECE_BYTES = LiveProtocol.MESSAGE_MAX_BYTES - LiveProtocol.HEADER_BYTES

/** Why a message was not taken. None of them ends a connection by itself. */
enum class MediaRefusal(val word: String) {
  UNKNOWN_KIND("unknown-kind"),
  TRUNCATED("truncated"),
  BAD_HEADER_LENGTH("bad-header-length"),
  EMPTY("empty"),
  TOO_LARGE("too-large"),
  UNKNOWN_CODEC("unknown-codec"),
  MALFORMED("malformed"),
}

/**
 * The header of a binary message, big-endian: u8 kind, u8 flags, u16 length of the header, u32 number, u32 time in ms,
 * u16 presentation minus decode time, u16 epoch (which config), u16 run (which source), u16 stream.
 */
data class MediaHeader(
  val kind: MediaKind,
  val flags: Int,
  val seq: Long,
  val timeMs: Long,
  val ptsMinusDtsMs: Int,
  val epoch: Int,
  val run: Int,
  val stream: Int,
) {
  /** The time or the source jumped before this message. */
  val isAfterJump: Boolean get() = flags and DISCONTINUITY != 0
  internal val hasMore: Boolean get() = flags and MORE != 0

  private companion object {
    const val DISCONTINUITY = 2
    const val MORE = 16
  }
}

class MediaMessage(val header: MediaHeader, val payload: ByteArray)

object MediaWire {
  private val KINDS = MediaKind.entries.associateBy { it.code }

  /** Reads one message. It never throws, whatever the bytes are. */
  fun read(bytes: ByteArray): Reading<MediaMessage, MediaRefusal> {
    if (bytes.size < LiveProtocol.HEADER_BYTES) return Reading.Refused(MediaRefusal.TRUNCATED)
    val kind = KINDS[u8(bytes, 0)] ?: return Reading.Refused(MediaRefusal.UNKNOWN_KIND)
    val header = MediaHeader(
      kind, flags = u8(bytes, 1), seq = u32(bytes, 4), timeMs = u32(bytes, 8), ptsMinusDtsMs = u16(bytes, 12),
      epoch = u16(bytes, 14), run = u16(bytes, 16), stream = u16(bytes, 18),
    )
    val length = u16(bytes, 2)
    val refusal = when {
      header.stream == 0 -> MediaRefusal.MALFORMED
      length < LiveProtocol.HEADER_BYTES -> MediaRefusal.BAD_HEADER_LENGTH
      length > bytes.size -> MediaRefusal.TRUNCATED
      length == bytes.size -> MediaRefusal.EMPTY
      bytes.size > LiveProtocol.MESSAGE_MAX_BYTES || bytes.size - length > kind.maxBytes -> MediaRefusal.TOO_LARGE
      header.hasMore && !kind.travelsInPieces -> MediaRefusal.MALFORMED
      else -> return Reading.Taken(MediaMessage(header, bytes.copyOfRange(length, bytes.size)))
    }
    return Reading.Refused(refusal)
  }

  /** One frame of voice. The counters go round at 32 bits. `null`: no frame the hub would take. */
  fun voice(seq: Long, timeMs: Long, stream: Int, payload: ByteArray): ByteArray? {
    if (seq < 0 || timeMs < 0 || stream !in 1..0xffff || payload.size !in 1..VoiceRate.FRAME_BYTES) return null
    val header = ByteArray(LiveProtocol.HEADER_BYTES)
    header[0] = MediaKind.VOICE.code.toByte()
    put(header, 2, LiveProtocol.HEADER_BYTES.toLong(), bytes = 2)
    put(header, 4, seq, bytes = 4)
    put(header, 8, timeMs, bytes = 4)
    // No presentation offset, no epoch, no run.
    put(header, 18, stream.toLong(), bytes = 2)
    return header + payload
  }

  internal fun u8(bytes: ByteArray, at: Int): Int = bytes[at].toInt() and 0xff
  private fun u16(bytes: ByteArray, at: Int): Int = (u8(bytes, at) shl 8) or u8(bytes, at + 1)
  internal fun u32(bytes: ByteArray, at: Int): Long = (u16(bytes, at).toLong() shl 16) or u16(bytes, at + 2).toLong()

  private fun put(into: ByteArray, at: Int, value: Long, bytes: Int) {
    for (index in 0 until bytes) into[at + index] = (value shr ((bytes - 1 - index) * 8)).toByte()
  }
}

/** What a decoder needs before the first frame. The rate is the camera's own: it is read, never assumed. */
class SoundConfig private constructor(
  val channels: Int,
  val sampleRate: Int,
  /** For example `mp4a.40.2`. */
  val codecString: String,
  /** The AudioSpecificConfig of the AAC. */
  val specificConfig: ByteArray,
) {
  companion object {
    private const val FIXED_BYTES = 8
    private const val AAC = 1

    /**
     * u8 codec, u8 channels, u8 and u8 the two lengths, u32 rate, the codec string, the decoder config. What follows is
     * a later addition.
     */
    fun read(bytes: ByteArray): Reading<SoundConfig, MediaRefusal> {
      if (bytes.size < FIXED_BYTES) return Reading.Refused(MediaRefusal.TRUNCATED)
      if (MediaWire.u8(bytes, 0) != AAC) return Reading.Refused(MediaRefusal.UNKNOWN_CODEC)
      val channels = MediaWire.u8(bytes, 1)
      val configAt = FIXED_BYTES + MediaWire.u8(bytes, 2)
      val end = configAt + MediaWire.u8(bytes, 3)
      val rate = MediaWire.u32(bytes, 4)
      if (channels !in 1..8 || end == configAt || rate !in 1..192_000) return Reading.Refused(MediaRefusal.MALFORMED)
      if (bytes.size < end) return Reading.Refused(MediaRefusal.TRUNCATED)
      val codec = bytes.copyOfRange(FIXED_BYTES, configAt)
      if (codec.size !in 1..64 || codec.any { it !in 0x21..0x7e }) return Reading.Refused(MediaRefusal.MALFORMED)
      return Reading.Taken(
        SoundConfig(channels, rate.toInt(), String(codec, Charsets.US_ASCII), bytes.copyOfRange(configAt, end)),
      )
    }
  }
}
