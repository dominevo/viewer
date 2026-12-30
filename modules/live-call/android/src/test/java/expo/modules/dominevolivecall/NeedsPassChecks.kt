package expo.modules.dominevolivecall

/** The Kotlin twins of `ios/Tests/NeedsPassTests.swift`, under the same names. */
private val noCredential = DoorbellRing("cid-1", 42, null)

private val Desk.needsPass: Boolean? get() = states.lastOrNull()?.needsPass

private fun Desk.hand(address: String = "http://192.168.1.5", token: String = "handed", livesMs: Long = 600_000) {
  expect("taken", null, calls.handPass("cid-1", address, Secret(token), 42, livesMs))
  clock.settle()
}

private fun Desk.unreachableOwn() = reply(status = null, body = ByteArray(0))

internal fun checkNeedsPass() {
  test("a life that is not one is refused") {
    val desk = Desk()
    desk.ring(noCredential)
    for (livesMs in listOf(0L, -1L, Long.MIN_VALUE)) {
      expect("$livesMs", "expired", desk.calls.handPass("cid-1", "https://hub.test", Secret("t"), 42, livesMs))
    }
    desk.clock.settle()
    expect("still needed", true, desk.needsPass)
    expect("no line", 0, desk.carriers.size)
  }

  test("a far end is held to an hour") {
    val desk = Desk()
    desk.ring(noCredential)
    desk.hand(livesMs = Long.MAX_VALUE)
    desk.carriers[0].pongs = true
    desk.greet()
    expect("served", false, desk.needsPass)
    desk.clock.advance(PassNeed.LIVES_MAX_MS - PassNeed.RENEW_BEFORE_MS + 1)
    expect("again", true, desk.needsPass)
  }

  test("a phone with a working own pass never takes one from the app") {
    val desk = Desk()
    desk.live()
    desk.reply(CallLiveVerb.ANSWERED)
    expect("not needed", false, desk.needsPass)
    expect("never", false, desk.states.any { it.needsPass })
    desk.hand()
    expect("one line", 1, desk.carriers.size)
    val asked = desk.tickets.size
    desk.carriers[0].drop()
    desk.clock.advance(1000)
    expect("the handed address is not dialled", 0, desk.offers.size)
    expect("its own way", asked + 1, desk.tickets.size)
    expect("its own token", "Bearer tok-s3cr3t", desk.tickets.last().headers["Authorization"])
  }

  test("a phone that cannot ask says so while it rings") {
    val desk = Desk()
    desk.ring(noCredential)
    expect("needed", true, desk.needsPass)
    desk.hand()
    expect("served", false, desk.needsPass)
    expect("a line", 1, desk.carriers.size)
  }

  test("a question that is still open wants nothing") {
    val desk = Desk()
    desk.ring()
    desk.answer()
    expect("open", false, desk.needsPass)
    desk.unreachableOwn()
    expect("failed", true, desk.needsPass)
  }

  test("the wait for a pass has its own bound from the answer") {
    val desk = Desk()
    desk.ring()
    desk.unreachableOwn()
    desk.clock.advance(60_000)
    desk.answer()
    desk.clock.advance(7999)
    expect("waiting", 0, desk.count("fail") + desk.count("fulfil"))
    desk.clock.advance(1)
    expect("failed", 1, desk.count("fail"))
    expect("over", false, desk.needsPass)
  }

  test("a pass handed late still has the time of a connection") {
    val desk = Desk()
    desk.ring()
    desk.unreachableOwn()
    desk.answer()
    desk.clock.advance(7500)
    desk.hand()
    desk.clock.advance(2000)
    expect("waiting", 0, desk.count("fail"))
    desk.greet()
    expect("connected", 1, desk.count("fulfil"))
  }

  test("a handed pass is wanted again a minute before its end") {
    val desk = Desk()
    desk.ring(noCredential)
    desk.hand(livesMs = 100_000)
    desk.greet()
    desk.carriers[0].pongs = true
    desk.clock.advance(39_999)
    expect("good", false, desk.needsPass)
    desk.clock.advance(1)
    expect("near its end", true, desk.needsPass)
    desk.hand(token = "handed-again")
    expect("good again", false, desk.needsPass)
    expect("the line that is on stays", 1, desk.carriers.size)
  }

  test("a handed pass the hub refuses is wanted again") {
    val desk = Desk()
    desk.ticketStatus = 401
    desk.ring(noCredential)
    desk.hand("https://hub.test")
    expect("refused", true, desk.needsPass)
    desk.ticketStatus = 200
    desk.hand("https://hub.test", token = "good")
    expect("good", false, desk.needsPass)
    expect("the new one", "Bearer good", desk.tickets.last().headers["Authorization"])
  }

  test("an own pass the hub refuses is asked again by the phone itself") {
    val desk = Desk()
    desk.ticketStatus = 401
    desk.ring()
    desk.reply()
    expect("not yet", false, desk.needsPass == true)
    expect("asked again", listOf("get cid-1", "get cid-1"), desk.asked)
    desk.unreachableOwn()
    expect("needed", true, desk.needsPass)
  }

  test("an own address that dies in the call lets the app help") {
    val desk = Desk()
    desk.live()
    desk.reply(CallLiveVerb.ANSWERED)
    desk.ticketStatus = null
    desk.carriers[0].drop()
    desk.clock.advance(1000)
    desk.clock.advance(1000)
    expect("needed", true, desk.needsPass)
    desk.hand()
    expect("served", false, desk.needsPass)
    expect("two lines", 2, desk.carriers.size)
    expect("by a data channel", 1, desk.offers.size)
    desk.greet(1)
    desk.hear(1)
    expect("live", LiveCallState.Live, desk.states.last().status.state)
  }

  test("a line that does not get through in three seconds wants a pass") {
    val desk = Desk()
    desk.ring()
    desk.reply()
    desk.answer()
    desk.clock.advance(2999)
    expect("its time", false, desk.needsPass)
    desk.clock.advance(1)
    expect("needed", true, desk.needsPass)
    expect("still waiting", 0, desk.count("fail"))
    desk.clock.advance(5000)
    expect("failed", 1, desk.count("fail"))
  }

  test("a hub that does not know the call asks nothing of the app") {
    val desk = Desk()
    desk.ring()
    desk.reply(status = 404, body = """{"reason":"unknown"}""".toByteArray())
    expect("never", false, desk.states.any { it.needsPass })
  }

  test("a second ring wants its own pass") {
    val desk = Desk()
    desk.live()
    desk.ring(DoorbellRing("cid-2", 7, null))
    expect("the second", "cid-2", desk.states.last().ring.callId)
    expect("needs", true, desk.needsPass)
    expect("the first", false, desk.states.last { it.ring.callId == "cid-1" }.needsPass)
  }

  test("only a phone with its own pass tells the hub the end itself") {
    val own = Desk()
    own.ringing()
    expect("said before the end can be", true, own.states.last().tellsHub)
    own.answer()
    own.end(RingEnd.HUNG_UP)
    expect("to the end", true, own.states.last().tellsHub)
    expect("told", 1, own.hangUps)
    val without = Desk()
    without.ring(noCredential)
    without.hand()
    without.answer()
    without.end(RingEnd.HUNG_UP)
    expect("never", false, without.states.any { it.tellsHub })
    expect("nothing told", 0, without.hangUps)
  }

  test("nothing that leaves the call on hangs it up") {
    val desk = Desk()
    desk.live()
    val second = DoorbellRing("cid-2", 7, "slot")
    desk.ring(second)
    desk.end(RingEnd.HUNG_UP, second)
    expect("the declined one only", listOf("hang_up cid-2"), desk.asked.filter { it.startsWith("hang_up") })
    desk.deactivate()
    desk.activate()
    expect("still one", 1, desk.hangUps)
    expect("on", null, desk.states.last { it.ring.callId == "cid-1" }.end)
  }
}
