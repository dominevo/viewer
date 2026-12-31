package expo.modules.dominevopushkit.callpush

/** What FCM says of a message: when its server took it (ms) and how long it may hold it (s). 0: it says nothing. */
data class PushTiming(val sentAtMs: Long = 0, val ttlSeconds: Int = 0)

/**
 * How long a ring may still ring, so that a phone whose clock is wrong still rings and a ring that is over does not.
 * The ring's expiry and FCM's send time are both servers' clocks: their difference (bounded by the ttl) is the ring's
 * life, and FCM hands nothing over after the ttl. The phone's clock only shortens that life when it agrees with it (an
 * age between 0 and the life). With no send time, or a ttl too long to bound anything, only the phone's clock is left:
 * it may be off by `SKEW_MS`, and past that the ring is over.
 */
object RingClock {
  /** A ttl over this says nothing of how old a message is. */
  private const val MAX_HELD_MS = 300_000L
  private const val SKEW_MS = 120_000L
  /** For a ring whose end cannot be told: a doorbell's usual ring. */
  private const val USUAL_RING_MS = 30_000L
  /** For a message that says no expiry: the longest a phone rings. */
  private const val UNKNOWN_EXPIRY_MS = 60_000L

  /** Milliseconds of life from `now`; 0 or less: over. */
  fun remainingMs(expiry: Long?, timing: PushTiming, now: Long): Long {
    val sent = timing.sentAtMs
    val held = timing.ttlSeconds * 1000L
    if (sent > 0 && held in 1..MAX_HELD_MS) {
      val life = minOf(expiry?.minus(sent) ?: held, held)
      val age = now - sent
      return if (age in 0 until life) life - age else life
    }
    val left = expiry?.minus(now) ?: return UNKNOWN_EXPIRY_MS
    return when {
      left > 0 -> left
      left > -SKEW_MS -> USUAL_RING_MS
      else -> 0
    }
  }
}
