package expo.modules.dominevolivecall

/** The Kotlin twins of `ios/Tests/DoorbellCallsTests.swift`, under the same names, without the iPhone's walkie. */
private val second = DoorbellRing("cid-2", 42, "slot")
private val elsewhere = DoorbellRing("cid-3", 7, "slot")

internal fun checkDoorbellCalls() {
  checkBothWaysAndOrder()
  checkSilenceAndOverEarly()
  checkOwnershipAndProtocol()
  checkButtonsAndPasses()
}

private fun checkBothWaysAndOrder() {
  test("a call answered on the phone is heard and talks both ways") {
    val desk = Desk()
    desk.ringing()
    expect("asked", listOf("get cid-1"), desk.asked)
    expect("no open", false, "send open" in desk.log)
    desk.answer()
    expect("asked", listOf("get cid-1", "answered cid-1"), desk.asked)
    expect("fulfilled", 1, desk.count("fulfil"))
    expect("not yet", 0, desk.audios[0].starts)
    desk.activate()
    desk.hear()
    expect("heard", true, desk.audios[0].played.isNotEmpty())
    desk.unmuteAndTalk()
    desk.speak()
    expect("one voice", 1, desk.carriers[0].voices.size)
    desk.end(RingEnd.HUNG_UP)
    expect("told", 1, desk.hangUps)
    expect("shut", false, desk.audios[0].hasTap)
    expect("word", "hung-up", desk.states.last().end)
    expect("the system asked for it", false, desk.log.any { it.startsWith("system end") })
  }

  test("the activation before the line is ready plays and records nothing early") {
    val desk = Desk()
    desk.ring()
    desk.answer()
    expect("ours", true, desk.activate())
    expect("not yet", false, "fulfil" in desk.log)
    expect("no tap", false, desk.audios[0].hasTap)
    expect("nothing", 0, desk.audios[0].played.size)
    desk.reply()
    desk.greet()
    expect("fulfilled", 1, desk.count("fulfil"))
    desk.hear()
    expect("heard", true, desk.audios[0].played.isNotEmpty())
    expect("no tap", false, desk.audios[0].hasTap)
  }

  test("the line ready before the activation plays and records nothing early") {
    val desk = Desk()
    desk.ringing()
    expect("nothing was answered", false, desk.activate())
    desk.answer()
    desk.hear()
    desk.mute(false)
    expect("not started", 0, desk.audios[0].starts)
    expect("nothing", 0, desk.audios[0].played.size)
    expect("no tap", false, desk.audios[0].hasTap)
    desk.activate()
    desk.hear()
    expect("heard", true, desk.audios[0].played.isNotEmpty())
    expect("tap", true, desk.audios[0].hasTap)
  }
}

private fun checkSilenceAndOverEarly() {
  test("an activation that never comes ends the call as failed") {
    val desk = Desk()
    desk.ringing()
    desk.answer()
    desk.clock.advance(1999)
    expect("not yet", false, "system end failed" in desk.log)
    desk.clock.advance(1)
    expect("ended", 1, desk.count("system end failed"))
    expect("fulfilled", 1, desk.count("fulfil"))
    expect("not failed", 0, desk.count("fail"))
    expect("logged", true, "42 call: ended, no-audio" in desk.lines)
    expect("told", 1, desk.hangUps)
  }

  test("an answer without a pass is failed once within eight seconds") {
    val desk = Desk()
    desk.ring()
    desk.answer()
    desk.clock.advance(7999)
    expect("waiting", 0, desk.count("fail") + desk.count("fulfil"))
    desk.clock.advance(1)
    expect("failed", 1, desk.count("fail"))
    expect("ended", 1, desk.count("system end failed"))
    desk.clock.advance(20_000)
    desk.end(RingEnd.HUNG_UP)
    expect("once", 1, desk.count("fail") + desk.count("fulfil"))
    expect("told", 1, desk.hangUps)
  }

  test("a line that comes late still has its time for the activation") {
    val desk = Desk()
    desk.ring()
    desk.answer()
    desk.clock.advance(2500)
    desk.reply()
    desk.greet()
    expect("fulfilled", 1, desk.count("fulfil"))
    desk.clock.advance(1500)
    expect("still on", false, "system end failed" in desk.log)
    desk.activate()
    expect("started", 1, desk.audios[0].starts)
  }

  test("hung up or cancelled while the pass is on its way opens nothing") {
    for (how in listOf(RingEnd.HUNG_UP, RingEnd.CANCELLED)) {
      val desk = Desk()
      desk.ring()
      if (how == RingEnd.HUNG_UP) desk.answer()
      desk.end(how)
      for (verb in desk.questions.map { it.verb }.filter { it != CallLiveVerb.HANG_UP }) desk.reply(verb)
      desk.activate()
      desk.clock.advance(20_000)
      expect("$how lines", 0, desk.carriers.size)
      expect("$how requests", 0, desk.requests.size)
      expect("$how told", 1, desk.hangUps)
      expect("$how opens", 0, desk.audios[0].opens)
      expect("$how starts", 0, desk.audios[0].starts)
      expect("$how failed", if (how == RingEnd.HUNG_UP) 1 else 0, desk.count("fail"))
    }
  }

  test("over while the ticket is on its way opens nothing") {
    val desk = Desk()
    desk.isHolding = true
    desk.ring()
    desk.reply()
    expect("one request", 1, desk.requests.size)
    desk.end(RingEnd.CANCELLED)
    desk.release()
    expect("no line", 0, desk.carriers.size)
    expect("told", 1, desk.hangUps)
  }

  test("over while the connection is on its way opens nothing") {
    val desk = Desk()
    desk.ring()
    desk.reply()
    desk.answer()
    desk.end(RingEnd.HUNG_UP)
    desk.greet()
    expect("closed", true, desk.carriers[0].isClosed)
    expect("no open", false, "send open" in desk.log)
    expect("told", 1, desk.hangUps)
    expect("no microphone", 0, desk.audios[0].opens)
  }

  test("over before the offer is given asks the hub nothing more") {
    val desk = Desk()
    desk.ring(DoorbellRing("cid-1", 42, null))
    desk.calls.handPass("cid-1", "http://hub.local", Secret("tok"), 42, 600_000)
    desk.clock.settle()
    expect("one offer", 1, desk.offers.size)
    desk.end(RingEnd.CANCELLED)
    desk.offers[0](Secret("offer"))
    desk.clock.settle()
    expect("nothing", 0, desk.requests.size)
  }

  test("a ring that ran out or was answered elsewhere is not hung up by this phone") {
    for (how in listOf(RingEnd.UNANSWERED, RingEnd.ANSWERED_ELSEWHERE)) {
      val desk = Desk()
      desk.ringing()
      desk.end(how)
      expect("$how", 0, desk.hangUps)
      expect("$how", true, desk.carriers[0].isClosed)
    }
  }
}

private fun checkOwnershipAndProtocol() {
  test("of two rings the activation goes to the one that was answered") {
    for (other in listOf(second, elsewhere)) {
      val desk = Desk()
      desk.ringing()
      desk.ringing(other)
      desk.answer()
      desk.activate()
      expect("${other.camera}", listOf(1, 0), desk.audios.map { it.starts })
      desk.answer(other)
      expect("the first gives the audio up", 1, desk.audios[0].stops)
      desk.end(RingEnd.HUNG_UP)
      desk.deactivate()
      desk.activate()
      expect("${other.camera}", listOf(1, 1), desk.audios.map { it.starts })
    }
  }

  test("a reset stops everything and the next ring works") {
    val desk = Desk()
    desk.live()
    desk.unmuteAndTalk()
    desk.calls.reset()
    desk.clock.settle()
    expect("stopped", 1, desk.audios[0].stops)
    expect("closed", true, desk.carriers[0].isClosed)
    expect("told", 1, desk.hangUps)
    expect("not ours", false, desk.activate())
    expect("free", false, desk.calls.holdsAudio)
    desk.ringing(second)
    desk.answer(second)
    expect("ours", true, desk.activate())
    expect("started", 1, desk.audios[1].starts)
    expect("fulfilled", 2, desk.count("fulfil"))
  }

  test("the call is reported before anything else is done") {
    val desk = Desk()
    desk.calls.ring(Desk.first) { desk.log.add("report") }
    expect("only the report", listOf("report"), desk.log)
    expect("nothing made", 0, desk.audios.size)
    desk.clock.settle()
    expect("with no help from JavaScript", listOf("report", "pass get"), desk.log)
  }

  test("every ring is reported whatever the protocol and also twice") {
    val desk = Desk()
    desk.isChosen = false
    desk.ring()
    desk.ring()
    desk.isChosen = true
    desk.ring(second)
    desk.ring(second)
    expect("reported", 4, desk.count("report"))
    expect("asked", listOf("get cid-2"), desk.asked)
    expect("one audio", 1, desk.audios.size)
  }

  test("a change of the setting during a call changes nothing of it") {
    val desk = Desk()
    desk.ringing()
    desk.isChosen = false
    desk.ring()
    expect("still ours", true, desk.calls.isNative("cid-1"))
    desk.answer()
    expect("ours", true, desk.activate())
    expect("started", 1, desk.audios[0].starts)
    val old = Desk()
    old.isChosen = false
    old.ring()
    old.isChosen = true
    old.ring()
    expect("not ours", false, old.calls.isNative("cid-1"))
    expect("nothing asked", emptyList<String>(), old.asked)
    expect("nothing made", 0, old.audios.size)
  }

  test("without the hub protocol nothing is asked of anybody") {
    val desk = Desk()
    desk.isChosen = false
    desk.ring()
    expect("not ours", false, desk.calls.isNative("cid-1"))
    desk.calls.handPass("cid-1", "https://hub.test", Secret("t"), 42, 600_000)
    expect("not ours", false, desk.activate())
    desk.end(RingEnd.HUNG_UP)
    expect("nothing", emptyList<String>(), desk.asked)
    expect("no line", 0, desk.carriers.size)
    expect("no audio", 0, desk.audios.size)
  }

  test("a call the platform cannot carry ends once") {
    val desk = Desk()
    desk.live()
    desk.calls.fail("cid-1", LiveCallEnd.AudioUnavailable)
    desk.calls.fail("cid-1", LiveCallEnd.AudioUnavailable)
    desk.clock.settle()
    expect("told the system", 1, desk.count("system end failed"))
    expect("told the hub", 1, desk.hangUps)
    expect("released", 1, desk.audios[0].stops)
    expect("free", false, desk.calls.holdsAudio)
  }
}

private fun checkButtonsAndPasses() {
  test("muted and unmuted from the lock screen as from the app") {
    val desk = Desk()
    desk.ringing()
    desk.mute(false)
    desk.answer()
    desk.activate()
    desk.hear()
    expect("an unmute before the answer is not one", true, desk.states.last().status.isMuted)
    desk.mute(true)
    expect("no microphone", 0, desk.audios[0].opens)
    expect("no talk", false, "ask talk" in desk.log)
    desk.unmuteAndTalk()
    expect("opened", 1, desk.audios[0].opens)
    expect("one session", 1, desk.requests.count { it.url.endsWith("talk/42/session") })
    expect("unmuted", false, desk.states.last().status.isMuted)
    desk.mute(true)
    desk.speak()
    expect("silence", MuLaw.SILENCE, desk.carriers[0].voices.last().first())
  }

  test("without the microphone permission the call listens and says so") {
    val desk = Desk()
    desk.live()
    desk.audios[0].microphone = MicrophoneStart.DENIED
    desk.mute(false)
    expect("said", true, desk.states.last().status.isMicrophoneDenied)
    expect("live", LiveCallState.Live, desk.states.last().status.state)
    expect("no talk", false, "ask talk" in desk.log)
  }

  test("the sound goes on after a deactivation with the microphone as it was left") {
    for (isMuted in listOf(true, false)) {
      val desk = Desk()
      desk.live()
      desk.unmuteAndTalk()
      desk.mute(isMuted)
      desk.deactivate()
      expect("shut", false, desk.audios[0].hasTap)
      expect("ours", true, desk.activate())
      expect("started", 2, desk.audios[0].starts)
      desk.hear()
      desk.speak()
      expect("voice", isMuted, desk.carriers[0].voices.last().first() == MuLaw.SILENCE)
      expect("heard", true, desk.audios[0].played.size > 4)
    }
  }

  test("the hub hears answered once also when JavaScript serves the call too") {
    val desk = Desk()
    desk.ringing()
    desk.answer()
    desk.answer()
    desk.calls.handPass("cid-1", "https://hub.test", Secret("t"), 42, 600_000)
    desk.clock.settle()
    desk.reply(CallLiveVerb.ANSWERED)
    expect("once", 1, desk.asked.count { it.startsWith("answered") })
    expect("one line", 1, desk.carriers.size)
    expect("fulfilled", 1, desk.count("fulfil"))
    expect("the second answer is failed", 1, desk.count("fail"))
  }

  test("a handed pass serves a call whose phone could not ask") {
    val desk = Desk()
    desk.ring(DoorbellRing("cid-1", 42, null))
    expect("asked nothing", emptyList<String>(), desk.asked)
    desk.calls.handPass("cid-1", "https://hub.test", Secret("t"), 7, 600_000)
    desk.clock.settle()
    expect("a pass for another camera", 0, desk.carriers.size)
    desk.calls.handPass("cid-1", "https://hub.test", Secret("t"), 42, 600_000)
    desk.clock.settle()
    desk.greet()
    desk.answer()
    expect("fulfilled", 1, desk.count("fulfil"))
    desk.end(RingEnd.HUNG_UP)
    expect("no credential to tell it with", 0, desk.hangUps)
  }

  test("the hub's refusal of the pass after the answer") {
    for ((status, reason, told) in listOf(
      Triple(404, "unknown", "system end remote_ended"), Triple(403, "no-access", "system end failed"),
    )) {
      val desk = Desk()
      val body = """{"reason":"$reason"}""".toByteArray()
      desk.ring()
      desk.reply(status = status, body = body)
      expect("it keeps ringing", 0, desk.count(told))
      desk.answer()
      desk.reply(CallLiveVerb.ANSWERED, status, body)
      expect(reason, 1, desk.count("fail"))
      expect(reason, 1, desk.count(told))
      expect(reason, reason, desk.states.last().end)
    }
  }

  test("a pass that failed during the ring is taken from the answer") {
    val desk = Desk()
    desk.ring()
    desk.reply(status = null, body = ByteArray(0))
    desk.answer()
    desk.reply(CallLiveVerb.ANSWERED)
    desk.greet()
    expect("fulfilled", 1, desk.count("fulfil"))
  }

  test("a hub without sound-only ends the answered call as too old and offers no media") {
    val desk = Desk()
    desk.ring()
    desk.reply()
    desk.greet(features = """"sound","talk"""")
    expect("keeps ringing", false, desk.log.any { it.startsWith("system end") })
    expect("word", "hub-too-old", desk.states.last().end)
    desk.answer()
    expect("failed", 1, desk.count("fail"))
    expect("ended", 1, desk.count("system end failed"))
    expect("no open", false, "send open" in desk.log)
    expect("no offer", 0, desk.offers.size)
  }

  test("no secret is in an address, a log or what the call says") {
    val desk = Desk()
    desk.live()
    desk.unmuteAndTalk()
    desk.clock.advance(16_000)
    desk.calls.handPass("cid-1", "https://hub.test", Secret("tok-s3cr3t"), 42, 600_000)
    val pass = CallPass("https://hub.test", 42, Secret("tok-s3cr3t"))
    val said = desk.log + desk.lines + desk.requests.map { it.url } + desk.states.map { "$it" } +
      listOf("$pass", "${PassOutcome.Pass(pass)}", "${desk.calls}", "${desk.requests.first()}")
    desk.end(RingEnd.HUNG_UP)
    expect("nowhere", emptyList<String>(), said.filter { "s3cr3t" in it })
    expect("in the header", true, desk.requests.any { it.headers["Authorization"] == "Bearer tok-s3cr3t" })
    expect("in the header", true, desk.requests.any { it.headers["x-dominevo-talk-session"] == "sid-s3cr3t" })
  }
}
