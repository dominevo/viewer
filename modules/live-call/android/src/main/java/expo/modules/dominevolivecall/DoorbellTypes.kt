package expo.modules.dominevolivecall

/**
 * One ring as the owner of doorbell calls knows it. `callId`: the hub's id of the ring, which is also the phone's.
 * `hubKey`: which registration of this phone is the hub that rang; `null` when there is none that may ask.
 */
data class DoorbellRing(val callId: String, val camera: Int, val hubKey: String?)

/** What is asked of `call-live/<callId>` with the phone's own credential: its pass, that it answered, that it hung up. */
enum class CallLiveVerb { GET, ANSWERED, HANG_UP }

/** `asked`: the https address the question went to. It may answer on any thread. */
fun interface CallLive {
  fun ask(verb: CallLiveVerb, ring: DoorbellRing, answered: (status: Int?, body: ByteArray, asked: String?) -> Unit)
}

/** How the system's call layer says a call of this owner is over. */
enum class RingEnd {
  HUNG_UP, DECLINED, CANCELLED, ANSWERED_ELSEWHERE, UNANSWERED, RESET;

  internal val cause: LiveCallEnd
    get() = if (this == HUNG_UP || this == DECLINED) LiveCallEnd.HungUp else LiveCallEnd.Cancelled

  /** Does this phone tell the hub it hung up. Not for a ring it never took part in ending. */
  internal val hangsUp: Boolean get() = this != ANSWERED_ELSEWHERE && this != UNANSWERED
}

/** How the system is told that this side ended a call. */
enum class SystemCallEnd {
  FAILED, REMOTE_ENDED;

  companion object {
    fun of(cause: LiveCallEnd): SystemCallEnd = when (cause) {
      LiveCallEnd.AudioUnavailable, LiveCallEnd.Failed, LiveCallEnd.ConnectionLost, LiveCallEnd.Interrupted -> FAILED
      is LiveCallEnd.Hub -> if (cause.end == CallEnd.HubTooOld || cause.end is CallEnd.Refused) FAILED else REMOTE_ENDED
      LiveCallEnd.HungUp, LiveCallEnd.Cancelled, LiveCallEnd.TooLong -> REMOTE_ENDED
    }
  }
}

/**
 * An end of an answered call that nobody asked for: what the person is told. A hang-up, a ring taken back or answered
 * elsewhere, the ten minutes and another call taking the phone are none.
 */
enum class CallFailure(val word: String) {
  NOT_CONNECTED("not-connected"),
  LOST("lost");

  companion object {
    /** `wasLive`: the person had the call, so it is a connection that was lost. */
    fun of(cause: LiveCallEnd, wasLive: Boolean): CallFailure? {
      val failed = if (wasLive) LOST else NOT_CONNECTED
      return when (cause) {
        LiveCallEnd.HungUp, LiveCallEnd.Cancelled, LiveCallEnd.TooLong, LiveCallEnd.Interrupted -> null
        LiveCallEnd.AudioUnavailable, LiveCallEnd.Failed, LiveCallEnd.ConnectionLost -> failed
        is LiveCallEnd.Hub -> if (cause.end == CallEnd.HungUp) null else failed
      }
    }
  }
}

/** `end`: why it is over, as a word; `null` while it is on. `needsPass`: the app has to hand in a pass (`PassNeed`).
 * `tellsHub`: this phone tells the hub the end of the call itself (`call-live`, its own credential). */
data class DoorbellState(
  val ring: DoorbellRing,
  val status: LiveCallStatus,
  val end: String?,
  val needsPass: Boolean,
  val tellsHub: Boolean,
  /** Set on the end of an answered call that failed. */
  val failure: CallFailure? = null,
)

/** The system's call layer, as far as the owner needs it. Everything may be called on the calls' thread. */
interface CallSystem {
  fun end(callId: String, how: SystemCallEnd)
  fun state(state: DoorbellState)
  fun talkRefused(ring: DoorbellRing, reason: TalkRefusal)
}
