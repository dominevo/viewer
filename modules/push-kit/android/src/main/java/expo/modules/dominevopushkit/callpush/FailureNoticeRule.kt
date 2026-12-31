package expo.modules.dominevopushkit.callpush

/**
 * Whether this phone may say that an answered call failed: only for the hub the app has on screen with somebody signed
 * in (`onScreenHub`, `null` with nobody), and not for one whose calls are silenced.
 */
object FailureNoticeRule {
  fun mayShow(ringHub: String?, onScreenHub: String?, isMuted: (hubKey: String) -> Boolean): Boolean =
    ringHub != null && ringHub == onScreenHub && !isMuted(ringHub)
}
