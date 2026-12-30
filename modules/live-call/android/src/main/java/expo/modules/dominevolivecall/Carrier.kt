package expo.modules.dominevolivecall

import java.net.URI
import java.net.URISyntaxException

/** Why a carrier is over. A closed list and no text: an exception can carry the address with its ticket. */
sealed interface CarrierEnd {
  /** It was open, and one side closed it. A data channel has no code: the `bye` before it says why. */
  data class Closed(val code: Int?) : CarrierEnd
  /** The hub did not take the ticket or the offer, or answered with something that is no carrier. */
  data object Refused : CarrierEnd
  /** It did not open in time. */
  data object Late : CarrierEnd
  /** No way there, no trust in the certificate, or the way broke. */
  data object Failed : CarrierEnd
}

sealed interface CarrierEvent {
  data object Opened : CarrierEvent
  data class Text(val text: String) : CarrierEvent
  class Bytes(val bytes: ByteArray) : CarrierEvent
  /** The last one, and there is always one, also after `close`. */
  data class Ended(val reason: CarrierEnd) : CarrierEvent
}

/**
 * The way to the hub for one call, whichever it is. Everything is called, and every event comes, on the one thread of
 * the executor it was made with. What is sent before it opens waits; what is sent after its end is thrown away.
 */
interface Carrier {
  fun open(events: (CarrierEvent) -> Unit)
  fun send(message: PageMessage)
  fun send(message: ByteArray)
  /** Handed over and not on the network yet: `CallLine.voice` asks for it. */
  val waitingBytes: Long
  /** What was sent before still leaves. */
  fun close(code: Int)
}

/** Which carrier an address of the hub gets. There is no third: a socket without TLS is never dialled. */
enum class CarrierRoute {
  SOCKET,
  CHANNEL,
  ;

  companion object {
    private val UNDERSCORE_HOST = Regex("[A-Za-z0-9.-]*_[A-Za-z0-9._-]*(:[0-9]*)?")

    fun of(address: String): CarrierRoute? {
      val uri = try {
        URI(address)
      } catch (_: URISyntaxException) {
        return null
      }
      // `java.net.URI` names no host that has an underscore, which a home network may give the hub.
      val hasHost = !uri.host.isNullOrEmpty() || UNDERSCORE_HOST.matches(uri.rawAuthority.orEmpty())
      if (!hasHost || uri.rawUserInfo != null) return null
      return when (uri.scheme?.lowercase()) {
        "https" -> SOCKET
        "http" -> CHANNEL
        else -> null
      }
    }
  }
}
