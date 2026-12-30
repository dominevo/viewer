package expo.modules.dominevolivecall

import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import okhttp3.ConnectionSpec
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString

/**
 * A WebSocket over TLS, for an https address. The one-shot ticket is in its URL, as the hub wants it, so the URL never
 * leaves this file: no event, no exception and no log has it, and a redirect that would carry it elsewhere ends the dial.
 */
class SocketCarrier internal constructor(
  private val request: Request,
  private val executor: ScheduledExecutorService,
  private val client: OkHttpClient,
  private val openMaxMs: Long,
) : Carrier {
  companion object {
    private const val OPEN_MAX_MS = 3000L
    private const val CLOSE_GRACE_MS = 3000L
    private const val SWITCHING_PROTOCOLS = 101
    private const val EXTENSIONS = "Sec-WebSocket-Extensions"

    /** `null`: not an https address. */
    fun to(address: String, ticket: Secret, executor: ScheduledExecutorService): SocketCarrier? =
      to(address, ticket, executor, OkHttpClient(), OPEN_MAX_MS)

    /** `client`: one that trusts the authority of a test's own server. */
    internal fun to(
      address: String, ticket: Secret, executor: ScheduledExecutorService, client: OkHttpClient, openMaxMs: Long,
    ): SocketCarrier? {
      val url = url(address, ticket) ?: return null
      val request = Request.Builder().url(url).header("Sec-WebSocket-Protocol", LiveProtocol.SUBPROTOCOL).build()
      val strict = client.newBuilder()
        .followRedirects(false)
        .followSslRedirects(false)
        .connectionSpecs(listOf(ConnectionSpec.MODERN_TLS))
        // The ticket works once.
        .retryOnConnectionFailure(false)
        // The library offers to have messages compressed, and holds a whole one, inflated, before its size is seen.
        .addInterceptor { chain -> chain.proceed(chain.request().newBuilder().removeHeader(EXTENSIONS).build()) }
        .build()
      return SocketCarrier(request, executor, strict, openMaxMs)
    }

    /** The library writes `https` for a WebSocket over TLS. */
    internal fun url(address: String, ticket: Secret): HttpUrl? {
      if (CarrierRoute.of(address) != CarrierRoute.SOCKET) return null
      val base = address.toHttpUrlOrNull()?.takeIf { it.isHttps } ?: return null
      return base.newBuilder()
        .encodedPath(base.encodedPath.removeSuffix("/") + LiveProtocol.ROUTE)
        .query(null).fragment(null)
        .addQueryParameter("ticket", ticket.exposed)
        .build()
    }
  }

  private sealed interface Message {
    class Text(val text: String) : Message
    class Bytes(val bytes: ByteArray) : Message
  }

  private var events: ((CarrierEvent) -> Unit)? = null
  private var socket: WebSocket? = null
  private var isOpen = false
  private var isOver = false
  private var before = emptyList<Message>()

  override val waitingBytes: Long get() = socket?.queueSize() ?: 0

  override fun open(events: (CarrierEvent) -> Unit) {
    if (socket != null || isOver) return
    this.events = events
    socket = client.newWebSocket(request, Listener())
    executor.schedule({ if (!isOpen) end(CarrierEnd.Late) }, openMaxMs, TimeUnit.MILLISECONDS)
  }

  override fun send(message: PageMessage) = give(Message.Text(message.text))
  override fun send(message: ByteArray) = give(Message.Bytes(message))

  override fun close(code: Int) {
    if (isOver) return
    if (!isOpen) return end(CarrierEnd.Closed(code))
    socket?.close(code, null)
    // What was said last still leaves, but a hub that does not answer is not waited for.
    end(CarrierEnd.Closed(code), graceMs = CLOSE_GRACE_MS)
  }

  private fun give(message: Message) {
    if (isOver) return
    if (!isOpen) {
      before = before + message
      return
    }
    val isGiven = when (message) {
      is Message.Text -> socket?.send(message.text)
      is Message.Bytes -> socket?.send(message.bytes.toByteString())
    }
    if (isGiven != true) end(CarrierEnd.Failed)
  }

  private fun opened(protocol: String?, extensions: String?) {
    if (isOver) return
    if (protocol != LiveProtocol.SUBPROTOCOL || extensions != null) return end(CarrierEnd.Refused)
    isOpen = true
    events?.invoke(CarrierEvent.Opened)
    val first = before
    before = emptyList()
    first.forEach(::give)
  }

  private fun heard(event: CarrierEvent, size: Int) {
    if (isOver || !isOpen) return
    if (size > LiveProtocol.MESSAGE_MAX_BYTES) end(CarrierEnd.Failed) else events?.invoke(event)
  }

  private fun end(reason: CarrierEnd, graceMs: Long = 0) {
    if (isOver) return
    isOver = true
    before = emptyList()
    val socket = socket
    if (graceMs > 0) executor.schedule({ socket?.cancel() }, graceMs, TimeUnit.MILLISECONDS) else socket?.cancel()
    val events = events
    this.events = null
    // Who closed it has finished before it hears of the end.
    executor.execute { events?.invoke(CarrierEvent.Ended(reason)) }
  }

  /** On the threads of the library. */
  private inner class Listener : WebSocketListener() {
    override fun onOpen(webSocket: WebSocket, response: Response) {
      val protocol = response.header("Sec-WebSocket-Protocol")
      val extensions = response.header(EXTENSIONS)
      executor.execute { opened(protocol, extensions) }
    }

    override fun onMessage(webSocket: WebSocket, text: String) {
      executor.execute { heard(CarrierEvent.Text(text), text.length) }
    }

    override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
      executor.execute { heard(CarrierEvent.Bytes(bytes.toByteArray()), bytes.size) }
    }

    override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
      executor.execute { end(CarrierEnd.Closed(code)) }
    }

    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
      val isAnswer = response != null && response.code != SWITCHING_PROTOCOLS
      executor.execute { end(if (isAnswer) CarrierEnd.Refused else CarrierEnd.Failed) }
    }
  }
}
