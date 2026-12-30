package expo.modules.dominevolivecall

import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * What a microphone gives, 16 bit mono at its own rate, to the 8 kHz of a voice: a windowed sinc, which also takes away
 * what 8 kHz cannot hold. It keeps its state from one piece to the next.
 */
internal class VoiceResampler(rate: Int) {
  private companion object {
    const val CUTOFF_HZ = 3600.0
    /** Zero crossings of the sinc on each side. */
    const val CROSSINGS = 8
  }

  private val step = rate.toDouble() / VoiceRate.SAMPLES_PER_SECOND
  private val cutoff = minOf(CUTOFF_HZ / rate, 0.45)
  private val half = ceil(CROSSINGS / (2 * cutoff)).toInt()
  private var waiting = ShortArray(half)
  /** Of the next sample to be made, as an index into `waiting`. */
  private var at = half.toDouble()

  fun add(samples: ShortArray): ShortArray {
    val all = waiting + samples
    val made = ArrayList<Short>((samples.size / step).toInt() + 2)
    while (at + half < all.size) {
      made.add(sample(all, at))
      at += step
    }
    val used = minOf((at - half).toInt(), all.size)
    waiting = all.copyOfRange(used, all.size)
    at -= used
    return made.toShortArray()
  }

  private fun sample(all: ShortArray, position: Double): Short {
    val first = ceil(position - half).toInt()
    var sum = 0.0
    var weight = 0.0
    for (index in first..(position + half).toInt()) {
      val away = index - position
      val turn = 2 * cutoff * away
      val sinc = if (turn == 0.0) 1.0 else sin(PI * turn) / (PI * turn)
      val part = sinc * (0.5 + 0.5 * cos(PI * away / (half + 1)))
      sum += part * all[index]
      weight += part
    }
    return (sum / weight).roundToInt().coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt()).toShort()
  }
}
