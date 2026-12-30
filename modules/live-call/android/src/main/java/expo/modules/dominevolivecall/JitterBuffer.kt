package expo.modules.dominevolivecall

/** One frame of the visitor's sound, not decoded. */
class SoundFrame(
  val timeMs: Long,
  /** Which source and which config it belongs to: a change of either is a new clock. */
  val run: Int,
  val epoch: Int,
  val isAfterJump: Boolean,
  val payload: ByteArray,
)

/**
 * Evens out the way of the sound: a frame plays about 100 ms after it could have at the earliest. One that is late is
 * thrown away, and the clock moves when the way itself became longer or shorter. The carrier is ordered, so no frame
 * overtakes another.
 */
class JitterBuffer {
  companion object {
    const val TARGET_MS = 100L
    /** More than this ahead is delay nobody needs: a stall ended, or the clock of the camera is fast. */
    private const val AHEAD_MAX_MS = 300L
    /** Nothing but late frames for so long: the way is longer now. */
    private const val LATE_MAX_MS = 200L
    private const val BACK_MAX_MS = 1000L
    internal const val FRAMES_MAX = 100
  }

  private var waiting = emptyList<SoundFrame>()
  /** Moment of playing minus time of the frame. */
  private var offsetMs: Long? = null
  private var last: SoundFrame? = null
  private var lateSinceMs: Long? = null

  val depth: Int get() = waiting.size

  /** When the next frame plays. */
  val nextAtMs: Long?
    get() {
      val offset = offsetMs ?: return null
      return waiting.firstOrNull()?.let { it.timeMs + offset }
    }

  /**
   * `false`: this frame came too late and was thrown away. Waiting frames that a moved clock has passed are thrown away
   * without a word: the answer is about this one alone.
   */
  fun arrived(frame: SoundFrame, now: Long): Boolean {
    if (isNewClock(frame)) clear()
    last = frame
    val offset = offsetMs ?: (now + TARGET_MS - frame.timeMs)
    offsetMs = offset
    val aheadMs = frame.timeMs + offset - now
    if (aheadMs < 0) {
      val since = lateSinceMs ?: now
      lateSinceMs = since
      if (now - since < LATE_MAX_MS) return false
      moveClock(frame, now)
    } else if (aheadMs > AHEAD_MAX_MS) {
      moveClock(frame, now)
    }
    lateSinceMs = null
    waiting = (waiting + frame).takeLast(FRAMES_MAX)
    return true
  }

  /** The frames whose moment has come, in order. */
  fun due(now: Long): List<SoundFrame> {
    val offset = offsetMs ?: return emptyList()
    val due = waiting.takeWhile { it.timeMs + offset <= now }
    waiting = waiting.drop(due.size)
    return due
  }

  fun clear() {
    waiting = emptyList()
    offsetMs = null
    last = null
    lateSinceMs = null
  }

  private fun isNewClock(frame: SoundFrame): Boolean {
    val last = last ?: return false
    return frame.isAfterJump || frame.run != last.run || frame.epoch != last.epoch ||
      frame.timeMs < last.timeMs - BACK_MAX_MS
  }

  private fun moveClock(frame: SoundFrame, now: Long) {
    val offset = now + TARGET_MS - frame.timeMs
    offsetMs = offset
    waiting = waiting.filter { it.timeMs + offset >= now }
  }
}
