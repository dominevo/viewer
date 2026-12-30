package expo.modules.dominevolivecall

import java.io.File
import java.security.KeyStore
import java.security.cert.CertificateFactory
import java.util.concurrent.Callable
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager
import okhttp3.OkHttpClient
import okhttp3.Request

private const val TICKET = "echo s3cr3t+/=&x"
private const val OFFER =
  "v=0\r\no=- 1 1 IN IP4 0.0.0.0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=mid:0\r\n"
private const val AUDIO = "m=audio 9 UDP/TLS/RTP/SAVPF 111\r\n"

/** Collects the events of a carrier, which come on its thread. */
private class Heard {
  private lateinit var thread: Thread
  val executor: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor { run ->
    Thread(run).also {
      it.isDaemon = true
      thread = it
    }
  }
  private val events = CopyOnWriteArrayList<String>()
  var onOpened: () -> Unit = {}

  fun take(event: CarrierEvent) {
    events += if (Thread.currentThread() === thread) said(event) else "on another thread: ${said(event)}"
    if (event is CarrierEvent.Opened) onOpened()
  }

  fun <T> on(run: () -> T): T = executor.submit(Callable(run)).get()
  val all: List<String> get() = events.toList()

  fun wait(ms: Long = 5000, isDone: (List<String>) -> Boolean): List<String> {
    val end = System.nanoTime() + ms * 1_000_000
    while (!isDone(all) && System.nanoTime() < end) Thread.sleep(5)
    return all
  }

  fun waitForEnd(): List<String> {
    wait { it.lastOrNull()?.startsWith("ended") == true }
    // Nothing comes after the end.
    Thread.sleep(50)
    return all
  }

  /** Everything that was put on the thread is done. */
  fun settle() = repeat(6) { on {} }

  private fun said(event: CarrierEvent): String = when (event) {
    is CarrierEvent.Opened -> "opened"
    is CarrierEvent.Text -> "text ${event.text}"
    is CarrierEvent.Bytes -> "bytes ${hex(event.bytes)}"
    is CarrierEvent.Ended -> "ended ${event.reason}"
  }
}

internal fun checkCarriers(vectors: File, server: String, authority: File) {
  checkRoutes(vectors)
  checkSocket(server, trusting(authority))
  checkChannel()
}

private fun checkRoutes(vectors: File) {
  val file = Json.parse(File(vectors, "protocol.json").readText())?.value as Map<*, *>
  val routes = file["routes"] as List<*>
  expect("there are routes", true, routes.isNotEmpty())
  for (vector in routes.map { it as Map<*, *> }) {
    val address = vector["address"] as String
    expect("route of $address", vector["route"], CarrierRoute.of(address)?.name?.lowercase())
    // A socket route is one that is dialled.
    expect("dialled: $address", vector["route"] == "socket", SocketCarrier.url(address, Secret(TICKET)) != null)
  }
  val query = "/addon/stream-broker/live-ws?ticket=echo%20s3cr3t%2B%2F%3D%26x"
  // The library writes `https` for a WebSocket over TLS.
  expect("the url", "https://hub.example$query", SocketCarrier.url("https://hub.example", Secret(TICKET)).toString())
  expect("... with a base", "https://hub.example:4443/base$query", SocketCarrier.url("https://hub.example:4443/base/?a=1#b", Secret(TICKET)).toString())
  for (other in listOf("http://hub.example", "ws://hub.example", "wss://hub.example", "https://a:b@hub.example")) {
    expect("never dialled: $other", null, SocketCarrier.to(other, Secret(TICKET), Heard().executor))
  }
}

private fun trusting(authority: File): OkHttpClient {
  val certificate = authority.inputStream().use { CertificateFactory.getInstance("X.509").generateCertificate(it) }
  val store = KeyStore.getInstance(KeyStore.getDefaultType()).apply {
    load(null)
    setCertificateEntry("authority", certificate)
  }
  val trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm()).apply { init(store) }
    .trustManagers.filterIsInstance<X509TrustManager>().first()
  val context = SSLContext.getInstance("TLS").apply { init(null, arrayOf(trust), null) }
  return OkHttpClient.Builder().sslSocketFactory(context.socketFactory, trust).build()
}

private fun checkSocket(server: String, client: OkHttpClient) {
  fun carrier(ticket: String, heard: Heard, with: OkHttpClient = client, openMaxMs: Long = 5000): SocketCarrier =
    checkNotNull(SocketCarrier.to(server, Secret(ticket), heard.executor, with, openMaxMs))
  fun events(ticket: String, with: OkHttpClient = client, openMaxMs: Long = 5000): List<String> {
    val heard = Heard()
    val carrier = carrier(ticket, heard, with, openMaxMs)
    heard.on { carrier.open(heard::take) }
    return heard.waitForEnd()
  }

  val heard = Heard()
  val echo = carrier(TICKET, heard)
  heard.on {
    echo.send(PageMessage.Hello)
    echo.send(byteArrayOf(1, 2, 3))
    echo.open(heard::take)
    echo.send(PageMessage.Ping(1))
  }
  val said = listOf("opened", "text heard ${PageMessage.Hello.text}", "bytes 010203", "text heard ${PageMessage.Ping(1).text}")
  expect("what is said before it opens goes first and in order", said, heard.wait { it.size == 4 })
  expect("nothing waits", 0L, heard.on { echo.waitingBytes })
  heard.on {
    echo.close(1000)
    echo.close(1000)
    echo.send(PageMessage.Hello)
  }
  expect("closed once", said + "ended Closed(code=1000)", heard.waitForEnd())

  val closing = Heard()
  val closes = carrier("close-code", closing)
  closing.onOpened = { closes.close(4006) }
  closing.on { closes.open(closing::take) }
  expect("closed as it opens", listOf("opened", "ended Closed(code=4006)"), closing.waitForEnd())
  Thread.sleep(200)
  val next = Heard()
  val asks = carrier("closed-with", next)
  next.on { asks.open(next::take) }
  expect("the hub heard the code", listOf("opened", "text 4006"), next.wait { it.size == 2 })
  next.on { asks.close(1000) }

  expect("the hub closes it", listOf("opened", "ended Closed(code=4001)"), events("closes"))
  expect("the way breaks", listOf("opened", "ended Failed"), events("drops"))
  expect("a message over the size of the protocol", listOf("opened", "ended Failed"), events("large"))
  expect("a refusal says nothing of the ticket", listOf("ended Refused"), events("unknown s3cr3t"))
  expect("a redirect to http", listOf("ended Refused"), events("redirect-http"))
  expect("a redirect to ws", listOf("ended Refused"), events("redirect-ws"))
  val asked = client.newCall(Request.Builder().url(server).build()).execute().use { it.body?.string() }
  expect("the plain port was never asked", "0", asked)
  expect("another protocol", listOf("ended Refused"), events("no-protocol"))
  val asked2 = Heard()
  val asksExtensions = carrier("compression", asked2)
  asked2.on { asksExtensions.open(asked2::take) }
  expect("no compression is asked for", listOf("opened", "text false"), asked2.wait { it.size == 2 })
  asked2.on { asksExtensions.close(1000) }
  expect("a compression nobody offered", listOf("ended Refused"), events("deflates-unasked"))
  expect("a certificate nobody trusts", listOf("ended Failed"), events(TICKET, with = OkHttpClient()))
  val began = System.nanoTime()
  expect("it opens in time or not at all", listOf("ended Late"), events("silent", openMaxMs = 300))
  expect("... and nobody waits longer", true, System.nanoTime() - began < 2_000_000_000)

  val early = Heard()
  val closed = carrier(TICKET, early)
  early.on {
    closed.open(early::take)
    closed.close(1000)
  }
  expect("closed before it opened", listOf("ended Closed(code=1000)"), early.waitForEnd())
}

/** A peer without a network. */
private class FakePeer(var offered: String? = OFFER) : ChannelPeer {
  val log = CopyOnWriteArrayList<String>()
  var isAnswerTaken = true
  var isFull = false
  lateinit var events: (ChannelPeerEvent) -> Unit
  override val waitingBytes = 0L

  override fun offer(events: (ChannelPeerEvent) -> Unit, made: (Secret?) -> Unit) {
    log += "offer"
    this.events = events
    made(offered?.let(::Secret))
  }

  override fun accept(answer: Secret, taken: (Boolean) -> Unit) {
    log += "accept"
    taken(isAnswerTaken)
  }

  override fun send(text: String): Boolean = given("text $text")
  override fun send(bytes: ByteArray): Boolean = given("bytes ${hex(bytes)}")
  override fun closeChannel() { log += "close channel" }
  override fun close() { log += "close" }

  private fun given(what: String): Boolean {
    if (!isFull) log += what
    return !isFull
  }
}

private class Channel(
  val peer: FakePeer = FakePeer(), openMaxMs: Long = 5000, closeGraceMs: Long = 5000,
  hub: AskHub = AskHub { _, answered -> answered(Secret(OFFER)) },
) {
  val heard = Heard()
  val carrier = ChannelCarrier(peer, heard.executor, openMaxMs, closeGraceMs, hub)

  fun open() = heard.on { carrier.open(heard::take) }.also { heard.settle() }
  fun event(event: ChannelPeerEvent) = peer.events(event).also { heard.settle() }
}

private fun checkChannel() {
  val hello = "text ${PageMessage.Hello.text}"
  val talks = Channel()
  talks.heard.on { talks.carrier.send(PageMessage.Hello) }
  talks.open()
  talks.heard.on { talks.carrier.send(byteArrayOf(7)) }
  expect("nothing is said before it opens", listOf("offer", "accept"), talks.peer.log.toList())
  talks.event(ChannelPeerEvent.Opened)
  talks.event(ChannelPeerEvent.Text("a"))
  talks.event(ChannelPeerEvent.Bytes(byteArrayOf(1)))
  expect("then all of it, in order", listOf("offer", "accept", hello, "bytes 07"), talks.peer.log.toList())
  expect("and it hears", listOf("opened", "text a", "bytes 01"), talks.heard.all)
  talks.heard.on {
    talks.carrier.send(PageMessage.Bye("normal"))
    talks.carrier.close(1000)
    talks.carrier.send(PageMessage.Hello)
  }
  talks.event(ChannelPeerEvent.Text("too late"))
  expect("what was said last still leaves", listOf("text ${PageMessage.Bye("normal").text}", "close channel"), talks.peer.log.takeLast(2))
  expect("nothing is heard after close", 3, talks.heard.all.size)
  talks.event(ChannelPeerEvent.Ended)
  expect("the end", "ended Closed(code=null)", talks.heard.waitForEnd().last())
  expect("the peer is let go", "close", talks.peer.log.last())

  for (offer in listOf(AUDIO + OFFER, OFFER + AUDIO, OFFER + OFFER, "v=0\r\n", "", OFFER + "a".repeat(LiveProtocol.OFFER_MAX_CHARS))) {
    var asked = 0
    val channel = Channel(FakePeer(offer)) { _, _ -> asked += 1 }
    channel.open()
    expect("an offer that is not one channel", listOf("ended Refused"), channel.heard.waitForEnd())
    expect("... is never asked", 0, asked)
    expect("... and is let go", listOf("offer", "close"), channel.peer.log.toList())
  }
  for (answer in listOf(null, "", OFFER + AUDIO, OFFER + "a".repeat(LiveProtocol.TEXT_MAX_CHARS))) {
    val channel = Channel { _, answered -> answered(answer?.let(::Secret)) }
    channel.open()
    expect("an answer that is not one channel", listOf("ended Refused"), channel.heard.waitForEnd())
    expect("... is not taken", listOf("offer", "close"), channel.peer.log.toList())
  }

  val none = Channel(FakePeer(null))
  none.open()
  expect("no offer", listOf("ended Failed"), none.heard.waitForEnd())
  val unread = Channel()
  unread.peer.isAnswerTaken = false
  unread.open()
  expect("an answer the stack does not take", listOf("ended Refused"), unread.heard.waitForEnd())
  val late = Channel(openMaxMs = 60) { _, _ -> }
  late.open()
  expect("it opens in time or not at all", listOf("ended Late"), late.heard.waitForEnd())
  late.event(ChannelPeerEvent.Opened)
  expect("... not later either", listOf("ended Late"), late.heard.all)
  val failing = Channel()
  failing.open()
  failing.event(ChannelPeerEvent.Ended)
  expect("the way fails while it opens", listOf("ended Failed"), failing.heard.waitForEnd())
  val full = Channel()
  full.open()
  full.event(ChannelPeerEvent.Opened)
  full.peer.isFull = true
  full.heard.on { full.carrier.send(PageMessage.Hello) }
  expect("a full buffer ends it", listOf("opened", "ended Failed"), full.heard.waitForEnd())
  val deaf = Channel(closeGraceMs = 60)
  deaf.open()
  deaf.event(ChannelPeerEvent.Opened)
  deaf.heard.on { deaf.carrier.close(1000) }
  expect("a hub that does not close its side", listOf("opened", "ended Closed(code=null)"), deaf.heard.waitForEnd())
}
