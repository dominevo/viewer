package expo.modules.dominevolivecall

import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

sealed interface ChannelPeerEvent {
  data object Opened : ChannelPeerEvent
  data class Text(val text: String) : ChannelPeerEvent
  class Bytes(val bytes: ByteArray) : ChannelPeerEvent
  /** The channel closed, or the way there failed. */
  data object Ended : ChannelPeerEvent
}

/**
 * One data channel of a WebRTC stack, as far as the carrier needs it. `WebrtcChannelPeer` is the real one. Its events
 * may come on any thread.
 */
interface ChannelPeer {
  /** Makes the channel and the offer. `null`: it could not. */
  fun offer(events: (ChannelPeerEvent) -> Unit, made: (Secret?) -> Unit)
  fun accept(answer: Secret, taken: (Boolean) -> Unit)
  fun send(text: String): Boolean
  fun send(bytes: ByteArray): Boolean
  val waitingBytes: Long
  /** Closes the channel: what was sent still leaves. */
  fun closeChannel()
  /** Lets go of everything. */
  fun close()
}

/** Gives the offer to the hub, over HTTP and with the login of the caller. `null`: refused, or no answer. */
fun interface AskHub {
  fun ask(offer: Secret, answered: (Secret?) -> Unit)
}

/**
 * The protocol over one WebRTC data channel, for an http address: a pipe with the encryption a plain socket lacks. No
 * media, no server that would find an address. The hub's answer has its addresses and it reads none of ours, so the
 * offer goes as it is made and no candidate follows.
 */
class ChannelCarrier internal constructor(
  private val peer: ChannelPeer,
  private val executor: ScheduledExecutorService,
  private val openMaxMs: Long,
  private val closeGraceMs: Long,
  private val hub: AskHub,
) : Carrier {
  constructor(peer: ChannelPeer, executor: ScheduledExecutorService, hub: AskHub) :
    this(peer, executor, LiveProtocol.CHANNEL_OPEN_MAX_MS.toLong(), CLOSE_GRACE_MS, hub)

  internal companion object {
    /** For the last message to leave, and the hub to close its side. */
    private const val CLOSE_GRACE_MS = 3000L

    /** One section, and it is a data channel. Anything else would be media. */
    fun isOneChannel(description: Secret): Boolean {
      val media = description.exposed.lineSequence().filter { it.startsWith("m=") }.toList()
      return media.size == 1 && media[0].startsWith("m=application ") && media[0].endsWith(" webrtc-datachannel")
    }
  }

  private enum class Phase { NEW, CONNECTING, OPEN, CLOSING, OVER }

  private sealed interface Message {
    class Text(val text: String) : Message
    class Bytes(val bytes: ByteArray) : Message
  }

  private var phase = Phase.NEW
  private var events: ((CarrierEvent) -> Unit)? = null
  private var before = emptyList<Message>()

  override val waitingBytes: Long get() = if (phase == Phase.OPEN || phase == Phase.CLOSING) peer.waitingBytes else 0

  override fun open(events: (CarrierEvent) -> Unit) {
    if (phase != Phase.NEW) return
    phase = Phase.CONNECTING
    this.events = events
    after(openMaxMs) { if (phase == Phase.CONNECTING) end(CarrierEnd.Late) }
    peer.offer({ event -> executor.execute { heard(event) } }) { offer -> executor.execute { offered(offer) } }
  }

  override fun send(message: PageMessage) = give(Message.Text(message.text))
  override fun send(message: ByteArray) = give(Message.Bytes(message))

  override fun close(code: Int) {
    if (phase == Phase.OVER || phase == Phase.CLOSING) return
    if (phase != Phase.OPEN) return end(CarrierEnd.Closed(null))
    phase = Phase.CLOSING
    peer.closeChannel()
    after(closeGraceMs) { end(CarrierEnd.Closed(null)) }
  }

  private fun offered(offer: Secret?) {
    if (phase != Phase.CONNECTING) return
    if (offer == null) return end(CarrierEnd.Failed)
    if (offer.exposed.length > LiveProtocol.OFFER_MAX_CHARS || !isOneChannel(offer)) return end(CarrierEnd.Refused)
    hub.ask(offer) { answer -> executor.execute { answered(answer) } }
  }

  private fun answered(answer: Secret?) {
    if (phase != Phase.CONNECTING) return
    if (answer == null || answer.exposed.length > LiveProtocol.TEXT_MAX_CHARS || !isOneChannel(answer)) {
      return end(CarrierEnd.Refused)
    }
    peer.accept(answer) { isTaken -> executor.execute { if (!isTaken) end(CarrierEnd.Refused) } }
  }

  private fun heard(event: ChannelPeerEvent) {
    when (event) {
      is ChannelPeerEvent.Opened -> {
        if (phase != Phase.CONNECTING) return
        phase = Phase.OPEN
        events?.invoke(CarrierEvent.Opened)
        val first = before
        before = emptyList()
        first.forEach(::give)
      }
      // After `close` nothing is heard any more, as on a socket.
      is ChannelPeerEvent.Text -> if (phase == Phase.OPEN) events?.invoke(CarrierEvent.Text(event.text))
      is ChannelPeerEvent.Bytes -> if (phase == Phase.OPEN) events?.invoke(CarrierEvent.Bytes(event.bytes))
      is ChannelPeerEvent.Ended -> end(if (phase == Phase.CONNECTING) CarrierEnd.Failed else CarrierEnd.Closed(null))
    }
  }

  private fun give(message: Message) {
    when (phase) {
      Phase.NEW, Phase.CONNECTING -> before = before + message
      Phase.OPEN -> {
        val isGiven = when (message) {
          is Message.Text -> peer.send(message.text)
          is Message.Bytes -> peer.send(message.bytes)
        }
        // Its buffer is full. What is lost cannot be made good on it.
        if (!isGiven) end(CarrierEnd.Failed)
      }
      Phase.CLOSING, Phase.OVER -> Unit
    }
  }

  private fun end(reason: CarrierEnd) {
    if (phase == Phase.OVER) return
    phase = Phase.OVER
    before = emptyList()
    peer.close()
    val events = events
    this.events = null
    executor.execute { events?.invoke(CarrierEvent.Ended(reason)) }
  }

  private fun after(ms: Long, run: () -> Unit) {
    executor.schedule(run, ms, TimeUnit.MILLISECONDS)
  }
}
