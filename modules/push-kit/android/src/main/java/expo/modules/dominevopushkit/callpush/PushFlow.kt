package expo.modules.dominevopushkit.callpush

/**
 * What the message service does with a ring push. The ring or the cancel is handed over at once; anything that may wait
 * for the network goes to `later`, so that the next message (a cancel) is never held back.
 */
class PushFlow(
  private val receive: (Map<String, String>, PushTiming) -> InboxAction,
  /** A `Ring` or a `Cancel`; it returns once the phone has taken it. */
  private val deliver: (InboxAction) -> Unit,
  private val dropped: (String) -> Unit,
  private val later: (() -> Unit) -> Unit,
  private val giveToken: () -> Unit,
) {
  fun handle(data: Map<String, String>, timing: PushTiming) {
    when (val action = receive(data, timing)) {
      is InboxAction.Drop -> dropped(action.why)
      else -> deliver(action)
    }
    later(giveToken)
  }
}

/** A cancel ends a ring that only rings: a call this phone answered stays, and one already over is over. */
object CancelRule {
  fun endsRing(isAnswered: Boolean, isEnded: Boolean): Boolean = !isAnswered && !isEnded
}
