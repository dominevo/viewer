package expo.modules.dominevolivecall

/**
 * Must the app's JavaScript hand in a pass for a call. The phone asks for its own and renews it; the app helps only when
 * that cannot serve.
 */
class PassNeed {
  internal companion object {
    /** So long before its end a handed pass is wanted again. */
    const val RENEW_BEFORE_MS = 60_000L
    /** The longest a handed pass is believed to be good. */
    const val LIVES_MAX_MS = 3_600_000L
  }

  private sealed interface Source {
    data object None : Source
    data object Own : Source
    data class Handed(val endsMs: Long) : Source
  }

  private var source: Source = Source.None
  /** The phone's last question for its own pass got none, or it cannot ask at all. */
  private var cannotAsk = false
  private var isRefused = false
  private var isOutOfReach = false
  private var isOver = false

  fun own() = take(Source.Own)

  fun ownFailed() {
    cannotAsk = true
  }

  fun handed(endsMs: Long) = take(Source.Handed(endsMs))

  /** The hub refused the token in use. */
  fun refused() {
    isRefused = true
  }

  /** No address of the pass in use leads to the hub. */
  fun reach(isOut: Boolean) {
    isOutOfReach = isOut
  }

  /** The call is over, or the hub said that no pass will serve it. */
  fun over() {
    isOver = true
  }

  private fun take(next: Source) {
    source = next
    isRefused = false
    isOutOfReach = false
    if (next == Source.Own) cannotAsk = false
  }

  fun needs(now: Long): Boolean {
    if (isOver) return false
    return when (val source = source) {
      Source.None -> cannotAsk
      Source.Own -> isOutOfReach || (isRefused && cannotAsk)
      is Source.Handed -> isOutOfReach || isRefused || now >= source.endsMs - RENEW_BEFORE_MS
    }
  }

  /** When `needs` turns true by time alone. */
  fun nextMs(now: Long): Long? {
    val handed = source as? Source.Handed ?: return null
    return if (needs(now) || isOver) null else handed.endsMs - RENEW_BEFORE_MS
  }
}
