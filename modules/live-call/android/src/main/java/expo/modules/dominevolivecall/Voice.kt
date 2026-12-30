package expo.modules.dominevolivecall

import kotlin.math.abs
import kotlin.math.min

/** G.711 mu-law, the voice of the talk plane. */
object MuLaw {
  private const val BIAS = 0x84
  private const val CLIP = 32_635
  /** Digital silence. */
  const val SILENCE: Byte = -1

  fun encode(sample: Short): Byte {
    val sign = if (sample < 0) 0x80 else 0
    val value = min(abs(sample.toInt()), CLIP) + BIAS
    var exponent = 7
    while (exponent > 0 && value and (0x80 shl exponent) == 0) exponent -= 1
    return (sign or (exponent shl 4) or ((value shr (exponent + 3)) and 0x0f)).inv().toByte()
  }

  fun decode(byte: Byte): Short {
    val value = byte.toInt().inv() and 0xff
    val magnitude = ((((value and 0x0f) shl 3) + BIAS) shl ((value shr 4) and 0x07)) - BIAS
    return (if (value and 0x80 != 0) -magnitude else magnitude).toShort()
  }
}

/** 40 ms of a voice, ready for the wire. */
class VoiceFrame(
  val payload: ByteArray,
  /** When its first sample was spoken, on the clock of the caller. */
  val spokenAtMs: Long,
)

/** Cuts what a microphone gives, 16 bit at 8 kHz in pieces of any size, into frames of 320 bytes. */
class VoiceFramer {
  private var waiting = ByteArray(0)

  /** `endedAtMs`: when the last of `samples` was spoken. */
  fun add(samples: ShortArray, endedAtMs: Long): List<VoiceFrame> {
    val all = waiting + ByteArray(samples.size) { MuLaw.encode(samples[it]) }
    val size = VoiceRate.FRAME_BYTES
    val whole = all.size / size
    waiting = all.copyOfRange(whole * size, all.size)
    return (0 until whole).map { index ->
      val first = index * size
      val behindMs = (all.size - first) * 1000L / VoiceRate.SAMPLES_PER_SECOND
      VoiceFrame(all.copyOfRange(first, first + size), endedAtMs - behindMs)
    }
  }

  /** What is left of a microphone that was closed is not the beginning of the next words. */
  fun clear() {
    waiting = ByteArray(0)
  }
}

/**
 * Whether a frame of voice may go now. One that may not is thrown away: a voice that queues behind a slow link is late
 * for the rest of the talk.
 */
internal class VoiceWindow {
  private companion object {
    /** Handed to the carrier and not on the network yet: about half a second of voice. */
    const val WAITING_MAX_BYTES = 4096
    /** Longer than the way there and back takes on a link that can be talked over. */
    const val UNCONFIRMED_MAX_MS = 1000L
    /** So much voice without a word of the hub: the link is dead. */
    const val UNHEARD_MAX_MS = 5000L
    /** Of a longer pause between two frames only so much counts: the phone stood still. */
    const val PAUSE_COUNTS_MS = 200L
  }

  private class Sent(val seq: Long, val atMs: Long)

  private var unconfirmed = emptyList<Sent>()
  private var lastAtMs: Long? = null
  private var askedAtMs: Long? = null
  private var unheardMs = 0L

  /** Asked once for each frame, whether it may go or not. `true`: nobody hears this voice. */
  fun isUnheard(now: Long): Boolean {
    unheardMs += min(now - (askedAtMs ?: now), PAUSE_COUNTS_MS)
    askedAtMs = now
    return unheardMs > UNHEARD_MAX_MS
  }

  fun mayGo(now: Long, waitingBytes: Long): Boolean {
    if (waitingBytes > WAITING_MAX_BYTES) return false
    val oldest = unconfirmed.firstOrNull()
    if (oldest == null || now - oldest.atMs <= UNCONFIRMED_MAX_MS) return true
    // One asks whether the link is back: the hub confirms only what reaches it.
    return now - (lastAtMs ?: now) >= UNCONFIRMED_MAX_MS
  }

  fun sent(seq: Long, now: Long) {
    unconfirmed = unconfirmed + Sent(seq, now)
    lastAtMs = now
  }

  /** The hub names the newest one it has read. */
  fun confirmed(seq: Long) {
    unheardMs = 0
    unconfirmed = unconfirmed.filter { it.seq > seq }
  }
}
