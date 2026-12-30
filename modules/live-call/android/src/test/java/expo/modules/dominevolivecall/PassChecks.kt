package expo.modules.dominevolivecall

import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * The Kotlin twins of `ios/Tests/PassTests.swift`, `HandedAddressTests.swift`, `HubHttpTests.swift` and
 * `LiveWithoutSoundTests.swift`, under the same names.
 */
internal fun checkPasses() {
  checkPassOfACall()
  checkHandedAddresses()
  checkRequests()
  checkOutcomes()
  checkSender()
  checkLiveWithoutSound()
}

private fun host(url: String) = java.net.URI(url).host

private fun checkPassOfACall() {
  fun tickets(desk: Desk) = desk.requests.filter { it.url.endsWith("auth.mintSocketTicket") }

  test("a line that does not get to the hub is dialled on the other address") {
    val desk = Desk()
    desk.ring()
    desk.reply()
    expect("first", "asked.test", host(tickets(desk).last().url))
    desk.carriers[0].drop()
    desk.answer()
    desk.clock.advance(1000)
    expect("then", "hub.test", host(tickets(desk).last().url))
    desk.greet(desk.carriers.size - 1)
    expect("fulfilled", 1, desk.count("fulfil"))
  }

  test("a long call asks its pass again and reconnects with the new one") {
    val desk = Desk()
    desk.live()
    desk.carriers[0].pongs = true
    desk.reply(CallLiveVerb.ANSWERED)
    desk.clock.advance(DoorbellCalls.PASS_RENEW_MS)
    val again = """{"deviceId":42,"talk":true,"token":"tok-again","expiresAt":1,"hubBase":"https://hub.test"}"""
    desk.reply(CallLiveVerb.GET, body = again.toByteArray())
    desk.carriers[0].drop()
    desk.clock.advance(1000)
    expect("two lines", 2, desk.carriers.size)
    expect("the new one", "Bearer tok-again", tickets(desk).last().headers["Authorization"])
    expect("a line that got to the hub keeps its way", "asked.test", host(tickets(desk).last().url))
  }

  test("a pass is not asked again once the call is over") {
    val desk = Desk()
    desk.live()
    desk.end(RingEnd.HUNG_UP)
    val asked = desk.asked.size
    desk.clock.advance(DoorbellCalls.PASS_RENEW_MS * 2)
    expect("no more", asked, desk.asked.size)
  }

  test("a pass handed in for a public http address is refused and said") {
    val desk = Desk()
    desk.ring(DoorbellRing("cid-1", 42, null))
    val why = desk.calls.handPass("cid-1", "http://hub.example.com", Secret("t"), 42, 600_000)
    desk.clock.settle()
    expect("why", "host", why)
    expect("nothing", 0, desk.carriers.size)
    expect("taken", null, desk.calls.handPass("cid-1", "http://192.168.1.5", Secret("t"), 42, 600_000))
    desk.clock.settle()
    expect("a line", 1, desk.carriers.size)
  }
}

private fun checkHandedAddresses() {
  fun refusal(text: String): String? = HandedAddress.refusal(text)?.word

  test("http is taken only for a private or mesh address or a local name") {
    for (good in listOf(
      "http://10.0.0.4:4480", "http://172.16.0.1", "http://172.31.255.1/", "http://192.168.1.5:80",
      "http://169.254.3.3", "http://100.64.0.7:4480", "http://hub.local", "http://Hub.LOCAL:4480",
      "http://[fd12:3456::1]:4480", "http://[fe80::1]", "https://hub.example.com", "https://203.0.113.5",
    )) expect(good, null, refusal(good))
    for (bad in listOf(
      "http://example.com", "http://203.0.113.5", "http://127.0.0.1", "http://[::1]", "http://172.32.0.1",
      "http://100.128.0.1", "http://[2001:db8::1]", "http://[::ffff:10.0.0.1]", "http://010.0.0.1", "http://10.1",
      "http://167772161", "http://hub.local.example.com", "http://.local", "http://local",
    )) expect(bad, "host", refusal(bad))
  }

  test("what could be read two ways is refused") {
    expect("user", "user-info", refusal("http://10.0.0.4@example.com"))
    expect("user", "user-info", refusal("https://user:pw@hub.example.com"))
    expect("port", "port", refusal("http://10.0.0.4:0"))
    expect("port", "port", refusal("http://10.0.0.4:70000"))
    expect("port", "port", refusal("http://10.0.0.4:8a"))
    expect("scheme", "scheme", refusal("ws://10.0.0.4"))
    expect("scheme", "scheme", refusal("10.0.0.4"))
    for (text in listOf(
      "http://example.com\\@10.0.0.4", "http://10.0.0.4%2F.example.com", "http://[fe80::1%25en0]",
      "http://10.0.0.4?x", "http://10.0.0.4 /a", "http://１０.0.0.4",
    )) expect(text, true, refusal(text) != null)
  }
}

private fun checkRequests() {
  val none = ByteArray(0)

  test("the talk session goes on in a header and never in the address") {
    val renew = HubRequest.talk("https://hub.test/base/", 42, Secret("tok-s3cr3t"), Secret("sid-s3cr3t"))!!
    expect("url", "https://hub.test/base/addon/stream-broker/talk/42/session", renew.url)
    expect("session", "sid-s3cr3t", renew.headers["x-dominevo-talk-session"])
    expect("login", "Bearer tok-s3cr3t", renew.headers["Authorization"])
    val first = HubRequest.talk("https://hub.test", 42, Secret("t"), null)!!
    expect("no session", null, first.headers["x-dominevo-talk-session"])
  }

  test("the answer of the talk plane") {
    expect("granted", TalkReply.Granted(Secret("abc")), HubRequest.talkReply(201, """{"sid":"abc"}""".toByteArray()))
    expect("busy", TalkReply.Refused(409, "busy"), HubRequest.talkReply(409, """{"reason":"busy"}""".toByteArray()))
    expect("nothing", TalkReply.Refused(null, null), HubRequest.talkReply(null, none))
  }

  fun access(
    requests: MutableList<HubHttpRequest>, body: String, address: String = "https://hub.test", isOver: Boolean = false,
  ) = HubRequest.access(
    CallPass(address, 42, Secret("tok")),
    { request, answered ->
      requests.add(request)
      answered(200, body.toByteArray())
    },
    { isOver },
  )

  test("a ticket and a channel are asked of the hub's procedures with the pass") {
    val requests = mutableListOf<HubHttpRequest>()
    var ticket: Secret? = null
    access(requests, """{"result":{"data":{"json":{"ticket":"t1","expiresAt":1}}}}""").ticket { ticket = it }
    expect("ticket", Secret("t1"), ticket)
    expect("url", "https://hub.test/trpc/auth.mintSocketTicket", requests[0].url)
    expect("login", "Bearer tok", requests[0].headers["Authorization"])
    expect("body", """{"json":{"addonId":"stream-broker","prefix":"live-ws"}}""", requests[0].body?.decodeToString())

    requests.clear()
    var answer: Secret? = null
    access(requests, """{"result":{"data":{"json":{"ticket":"t2","answer":"sdp"}}}}""", "http://hub.test")
      .channel.ask(Secret("offer")) { answer = it }
    expect("answer", Secret("sdp"), answer)
    expect(
      "paths", listOf("/trpc/auth.mintSocketTicket", "/trpc/auth.openMediaChannel"),
      requests.map { java.net.URI(it.url).path },
    )
    expect(
      "body", """{"json":{"addonId":"stream-broker","offer":"offer","prefix":"live-ws","ticket":"t2"}}""",
      requests[1].body?.decodeToString(),
    )
  }

  test("nothing is asked once the call is over") {
    val requests = mutableListOf<HubHttpRequest>()
    var ticket: Secret? = Secret("x")
    access(requests, "{}", isOver = true).ticket { ticket = it }
    expect("none", null, ticket)
    expect("no request", 0, requests.size)
  }
}

private fun checkOutcomes() {
  fun read(status: Int?, body: String, asked: String? = "https://asked.test") =
    PassOutcome.read(status, body.toByteArray(), 42, asked)
  fun pass(camera: Int = 42, hubBase: String = "https://hub.test") =
    """{"deviceId":$camera,"talk":true,"token":"tok","expiresAt":1,"hubBase":"$hubBase"}"""
  fun used(outcome: PassOutcome) = (outcome as? PassOutcome.Pass)?.pass?.address

  test("each answer of the hub has its own outcome") {
    expect("unknown", PassOutcome.Unknown, read(404, """{"reason":"unknown"}"""))
    expect("route", PassOutcome.Unreachable, read(404, "Not Found"))
    expect("scope", PassOutcome.Scope, read(403, """{"reason":"scope"}"""))
    expect("access", PassOutcome.NoAccess, read(403, """{"reason":"no-access"}"""))
    expect("login", PassOutcome.Scope, read(401, "{}"))
    expect("silence", PassOutcome.Unreachable, read(null, ""))
    expect("gateway", PassOutcome.Unreachable, read(502, ""))
    expect("page", PassOutcome.Malformed, read(200, "<html>"))
    expect("camera", PassOutcome.Malformed, read(200, pass(camera = 7)))
    expect("too long", PassOutcome.Malformed, read(200, pass() + " ".repeat(HubRequest.BODY_MAX_BYTES)))
  }

  test("the pass is used over https only") {
    expect("asked", "https://asked.test", used(read(200, pass(hubBase = "https://named.test"))))
    expect("named", "https://named.test", used(read(200, pass(hubBase = "https://named.test"), asked = null)))
    expect("plain", "https://asked.test", used(read(200, pass(hubBase = "http://named.test"))))
    expect("none", PassOutcome.Malformed, read(200, pass(hubBase = "http://named.test"), asked = null))
  }

  test("a hub that names no address is used at the one that answered") {
    val body = """{"deviceId":42,"talk":true,"token":"tok","expiresAt":1}"""
    expect("asked", "https://asked.test", used(read(200, body)))
    expect("no other", null, (read(200, body) as PassOutcome.Pass).pass.other)
    expect("no address at all", PassOutcome.Malformed, read(200, body, asked = null))
  }

  test("the address that answered comes before the one the hub names") {
    val both = (read(200, pass(hubBase = "https://named.test")) as PassOutcome.Pass).pass
    expect("first", "https://asked.test", both.address)
    expect("second", "https://named.test", both.other)
    expect("once", null, (read(200, pass(hubBase = "https://asked.test")) as PassOutcome.Pass).pass.other)
  }
}

/** The real sender, against a server of the test's own on this machine. */
private fun checkSender() {
  val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
  val seen = mutableListOf<String>()
  server.createContext("/") { exchange ->
    seen.add("${exchange.requestMethod} ${exchange.requestURI.path} ${exchange.requestHeaders.getFirst("Authorization")}")
    exchange.requestBody.readBytes()
    val path = exchange.requestURI.path
    if (path == "/moved") exchange.responseHeaders.add("Location", "/elsewhere")
    val body = if (path == "/long") ByteArray(HubRequest.BODY_MAX_BYTES + 1) { 'a'.code.toByte() } else "ok".toByteArray()
    exchange.sendResponseHeaders(if (path == "/moved") 307 else 200, body.size.toLong())
    exchange.responseBody.use { it.write(body) }
  }
  server.start()
  val base = "http://127.0.0.1:${server.address.port}"
  fun send(url: String, headers: Map<String, String> = mapOf("Authorization" to "Bearer t")): Pair<Int?, String>? {
    var answer: Pair<Int?, String>? = null
    val done = CountDownLatch(1)
    HubSender().send(HubHttpRequest(url, headers)) { status, body ->
      answer = status to body.decodeToString()
      done.countDown()
    }
    done.await(20, TimeUnit.SECONDS)
    return answer
  }
  try {
    test("a request is a post with its headers") {
      expect("answer", 200 to "ok", send("$base/here"))
      expect("seen", "POST /here Bearer t", seen.last())
    }
    test("no redirect is followed") {
      seen.clear()
      expect("status", 307, send("$base/moved")?.first)
      expect("one request", 1, seen.size)
    }
    test("a body that is too long is dropped") {
      expect("answer", 200 to "", send("$base/long"))
    }
    test("a request that cannot be made or answered says nothing of its values") {
      expect("a value", null to "", send("$base/here", mapOf("Authorization" to "Bearer s3cr3t\n")))
      expect("an address", null to "", send("not an address"))
      expect("nobody there", null to "", send("http://127.0.0.1:1/x"))
    }
  } finally {
    server.stop(0)
  }
}

/** A call is on once its line is open: a camera may give no sound at all. */
private fun checkLiveWithoutSound() {
  fun answered(): Desk = Desk().also {
    it.ringing()
    it.carriers[0].pongs = true
    it.answer()
    it.activate()
  }
  val silent = """{"t":"opened","stream":1,"audio":false,"talk":true}"""
  val waking = """{"t":"state","stream":1,"state":"waking"}"""
  val lost = """{"t":"ended","stream":1,"reason":"source-lost","fallback":false}"""

  test("a camera without sound is a live call that listens to nothing and can talk") {
    val desk = answered()
    desk.word(silent)
    desk.clock.advance(30_000)
    expect("not ended", 0, desk.count("system end failed"))
    expect("live", LiveCallState.Live, desk.states.last().status.state)
    expect("silent", CameraSound.SILENT, desk.states.last().status.sound)
    desk.unmuteAndTalk()
    desk.speak()
    expect("talks", true, desk.carriers[0].voices.isNotEmpty())
  }

  test("a waking camera is waited for longer") {
    val desk = answered()
    desk.word(waking)
    desk.clock.advance(15_000)
    expect("not ended", 0, desk.count("system end failed"))
    expect("waking", CameraSound.WAKING, desk.states.last().status.sound)
    desk.word(silent)
    expect("live", LiveCallState.Live, desk.states.last().status.state)
  }

  test("a camera that never wakes ends the call after twenty seconds") {
    val desk = answered()
    desk.word(waking)
    desk.clock.advance(LiveCall.WAKING_MAX_MS)
    expect("ended", 1, desk.count("system end failed"))
  }

  test("a line that does not open still ends the call soon") {
    val desk = answered()
    desk.clock.advance(LiveCall.OPEN_MAX_MS)
    expect("ended", 1, desk.count("system end failed"))
  }

  test("a camera without sound that went away is live again once opened") {
    val desk = answered()
    desk.word(silent)
    for (stream in 2..8) {
      desk.word("""{"t":"ended","stream":${stream - 1},"reason":"source-lost","fallback":false}""")
      expect("away", LiveCallState.Reconnecting, desk.states.last().status.state)
      desk.clock.advance(1000)
      desk.word("""{"t":"opened","stream":$stream,"audio":false,"talk":true}""")
      desk.clock.advance(12_000)
      expect("stream $stream", LiveCallState.Live, desk.states.last().status.state)
    }
    expect("not ended", 0, desk.count("system end failed") + desk.count("system end remote_ended"))
  }

  test("a waking camera is also waited for when it is opened again") {
    val desk = answered()
    desk.word(silent)
    desk.word(lost)
    desk.clock.advance(1000)
    desk.word("""{"t":"state","stream":2,"state":"waking"}""")
    desk.clock.advance(15_000)
    expect("not ended", 0, desk.count("system end failed"))
    expect("away", LiveCallState.Reconnecting, desk.states.last().status.state)
    desk.word("""{"t":"opened","stream":2,"audio":false,"talk":true}""")
    expect("live", LiveCallState.Live, desk.states.last().status.state)
  }
}
