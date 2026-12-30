package expo.modules.dominevolivecall

/** Names and sizes of the live protocol, as far as a call uses them. A check holds them to the hub's own. */
object LiveProtocol {
  const val SUBPROTOCOL = "dominevo.media.v1"
  /** Behind the address of the hub. */
  const val ROUTE = "/addon/stream-broker/live-ws"
  const val HEADER_BYTES = 20
  /** The talk session of a request is named here, never in its address. */
  const val TALK_SESSION_HEADER = "x-dominevo-talk-session"
  /** One message on the carrier, with its header. */
  const val MESSAGE_MAX_BYTES = 60 * 1024
  /** In UTF-16 units, as the hub counts. */
  const val TEXT_MAX_CHARS = 16 * 1024
  /** Arrays and objects inside one another. The phone's own limit, far over any message. */
  const val TEXT_MAX_DEPTH = 64
  const val OFFER_MAX_CHARS = 8192
  /** From the offer to the open channel: the hub drops a set-up that takes longer. */
  const val CHANNEL_OPEN_MAX_MS = 10_000
  const val CLOSE_NORMAL = 1000
  const val CLOSE_PROTOCOL_ERROR = 4006
}

/** The voice of a talk: mu-law, 8 kHz, mono. */
object VoiceRate {
  const val SAMPLES_PER_SECOND = 8000
  /** 40 ms, which is also the longest frame the hub takes. */
  const val FRAME_BYTES = 320
  /** The hub plays nothing that is later. */
  const val LATE_MAX_MS = 300
}

/** A ticket, a talk session or an SDP. However it is printed or logged, it says nothing of itself. */
class Secret(
  /** For the wire, and for nothing else. */
  val exposed: String,
) {
  override fun toString(): String = "(secret)"
  override fun equals(other: Any?): Boolean = other is Secret && other.exposed == exposed
  override fun hashCode(): Int = exposed.hashCode()
}

/** What a reader makes of bytes or text it was given. */
sealed interface Reading<out V, out R> {
  data class Taken<V>(val value: V) : Reading<V, Nothing>
  data class Refused<R>(val reason: R) : Reading<Nothing, R>
}
