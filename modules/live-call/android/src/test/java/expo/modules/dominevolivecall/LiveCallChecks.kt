package expo.modules.dominevolivecall

/** The Kotlin twins of `ios/Tests/LiveCallTests.swift` and `ReopenTests.swift`, under the same names. */
private val farewell = listOf("mic close", "send talk.stop", "send close", "send bye", "close 1000", "audio stop")

private fun ended(end: LiveCallEnd) = LiveCallState.Ended(end)

internal fun checkLiveCall() {
  checkStartAndAnswer()
  checkEnds()
  checkLink()
  checkInterruptionsAndRoutes()
  checkRefusalsAndLimits()
  checkReopen()
}

private fun checkStartAndAnswer() {
  test("nothing plays and no microphone exists before both the answer and the activation") {
    for (isAnswerFirst in listOf(true, false)) {
      val phone = Phone()
      phone.ring()
      phone.call.setMuted(false)
      if (isAnswerFirst) phone.call.answer() else phone.call.systemActivated()
      phone.hubOpens()
      phone.config()
      phone.sound(5)
      expect("no start", 0, phone.audio.starts)
      expect("nothing played", 0, phone.audio.played.size)
      expect("no tap", false, phone.audio.hasTap)
      expect("no open", false, "mic open" in phone.log)
      if (isAnswerFirst) phone.call.systemActivated() else phone.call.answer()
      phone.hubOpens()
      expect("started", 1, phone.audio.starts)
      expect("the early unmute holds", true, phone.audio.hasTap)
      phone.config()
      phone.sound(5)
      expect("heard", true, phone.audio.played.isNotEmpty())
      expect("live", LiveCallState.Live, phone.state)
    }
  }

  test("the states of a call that goes well") {
    val phone = Phone()
    phone.call.prepare(42, phone.hub.access)
    expect("preparing", LiveCallStatus(LiveCallState.Preparing), phone.call.status)
    phone.greet()
    expect("ringing", LiveCallState.Ringing, phone.state)
    expect("nothing opened", false, "send open" in phone.log)
    phone.call.answer()
    expect("connecting", LiveCallState.Connecting, phone.state)
    phone.call.systemActivated()
    phone.hubOpens()
    phone.config()
    phone.sound(4)
    expect("states", listOf(LiveCallState.Ringing, LiveCallState.Connecting, LiveCallState.Live), phone.states)
    expect("muted", true, phone.call.status.isMuted)
    expect("no tap", false, phone.audio.hasTap)
  }

  test("the microphone is opened by the first unmute and kept while muted later") {
    val phone = Phone.live()
    expect("no tap", false, phone.audio.hasTap)
    phone.talk()
    expect("tap", true, phone.audio.hasTap)
    expect("unmuted", false, phone.call.status.isMuted)
    phone.speak()
    expect("the voice", MuLaw.encode(9000), phone.voices.last().first())
    phone.call.setMuted(true)
    phone.speak()
    expect("kept", true, phone.audio.hasTap)
    expect("silence", MuLaw.SILENCE, phone.voices.last().first())
    expect("only silence", true, phone.voices.last().all { it == MuLaw.SILENCE })
    expect("two", 2, phone.voices.size)
    expect("one open", 1, phone.count("mic open"))
  }

  test("without permission the visitor is heard and it says so") {
    val phone = Phone.live()
    phone.audio.microphone = MicrophoneStart.DENIED
    phone.call.setMuted(false)
    expect("denied", true, phone.call.status.isMicrophoneDenied)
    expect("muted", true, phone.call.status.isMuted)
    expect("no talk asked", false, "ask talk" in phone.log)
    val before = phone.audio.played.size
    phone.sound(5)
    expect("heard", true, phone.audio.played.size > before)
    expect("live", LiveCallState.Live, phone.state)
  }

  test("a silenced capture is told, sent as silence, and said over when it is over") {
    val phone = Phone.live()
    phone.talk()
    phone.audio.events?.invoke(CallAudioEvent.Silenced(true))
    expect("told", true, phone.call.status.isMicrophoneSilenced)
    expect("in the news", true, phone.statuses.last().isMicrophoneSilenced)
    phone.speak()
    expect("not taken as talking", true, phone.voices.last().all { it == MuLaw.SILENCE })
    phone.audio.events?.invoke(CallAudioEvent.Silenced(false))
    expect("over", false, phone.statuses.last().isMicrophoneSilenced)
    phone.speak()
    expect("the voice again", MuLaw.encode(9000), phone.voices.last().first())
  }

  test("a silence told while the microphone is being opened is kept") {
    val phone = Phone.live()
    phone.audio.beforeOpened = { phone.audio.events?.invoke(CallAudioEvent.Silenced(true)) }
    phone.talk()
    expect("told", true, phone.call.status.isMicrophoneSilenced)
  }

  test("a missing activation ends the call after two seconds") {
    val phone = Phone()
    phone.ring()
    phone.call.answer()
    phone.hubOpens()
    phone.clock.advance(1999)
    expect("still", LiveCallState.Live, phone.state)
    phone.clock.advance(1)
    expect("over", ended(LiveCallEnd.AudioUnavailable), phone.state)
    expect("never started", 0, phone.audio.starts)
  }

  test("a line not open three seconds after the answer ends the call") {
    val phone = Phone()
    phone.ring()
    phone.call.answer()
    phone.clock.advance(1500)
    phone.call.systemActivated()
    phone.clock.advance(1499)
    expect("still", LiveCallState.Connecting, phone.state)
    phone.clock.advance(1)
    expect("over", ended(LiveCallEnd.Failed), phone.state)
    expect("stopped", 1, phone.audio.stops)
  }

  test("an engine that does not start ends the call") {
    val phone = Phone()
    phone.audio.isStartable = false
    phone.ring()
    phone.call.answer()
    phone.call.systemActivated()
    expect("over", ended(LiveCallEnd.AudioUnavailable), phone.state)
  }
}

private fun checkEnds() {
  test("the end gives everything back in order and once") {
    val phone = Phone.live()
    phone.talk()
    phone.log.clear()
    phone.call.end(LiveCallEnd.HungUp)
    phone.call.end(LiveCallEnd.HungUp)
    phone.call.end(LiveCallEnd.Cancelled)
    expect("in order", farewell + "state ended", phone.log)
    expect("the first", ended(LiveCallEnd.HungUp), phone.state)
  }

  test("after the end nothing does anything") {
    val phone = Phone.live()
    phone.talk()
    phone.call.end(LiveCallEnd.Cancelled)
    phone.log.clear()
    phone.call.answer()
    phone.call.systemDeactivated()
    phone.call.systemActivated()
    phone.call.setMuted(true)
    phone.call.setMuted(false)
    phone.call.setRoute(CallRoute.SPEAKER)
    phone.call.prepare(7, phone.hub.access)
    phone.speak()
    phone.sound(3)
    phone.audio.events?.invoke(CallAudioEvent.Changed)
    phone.carrier.drop()
    phone.clock.advance(700_000)
    expect("nothing", emptyList<String>(), phone.log)
    expect("state", ended(LiveCallEnd.Cancelled), phone.state)
    expect("one dial", 1, phone.hub.dials)
  }

  test("the end from every state") {
    val steps: List<Pair<String, (Phone) -> Unit>> = listOf(
      "new" to { _ -> },
      "preparing" to { p -> p.call.prepare(42, p.hub.access) },
      "ringing" to { p -> p.ring() },
      "answered" to { p -> p.ring(); p.call.answer() },
      "activated only" to { p -> p.ring(); p.call.systemActivated() },
      "connecting" to { p -> p.ring(); p.call.answer(); p.call.systemActivated() },
      "live" to { p -> p.answerAndHear() },
      "talking" to { p -> p.answerAndHear(); p.talk() },
      "interrupted" to { p -> p.answerAndHear(); p.talk(); p.call.systemDeactivated() },
      "reconnecting" to { p -> p.answerAndHear(); p.talk(); p.carrier.drop() },
    )
    for ((name, step) in steps) {
      val phone = Phone()
      step(phone)
      phone.call.end(LiveCallEnd.HungUp)
      phone.call.end(LiveCallEnd.Cancelled)
      phone.clock.advance(20_000)
      expect(name, ended(LiveCallEnd.HungUp), phone.state)
      expect(name, phone.audio.starts, phone.audio.stops)
      expect(name, true, phone.audio.stops <= 1)
      expect(name, false, phone.audio.hasTap)
      expect(name, true, phone.hub.carriers.all { it.isClosed })
      expect(name, 1, phone.count("state ended"))
    }
  }

  test("the first cause wins") {
    val hubFirst = Phone.live()
    hubFirst.hubSays("""{"t":"bye","reason":"access-changed"}""")
    hubFirst.call.end(LiveCallEnd.HungUp)
    expect("the hub", ended(LiveCallEnd.Hub(CallEnd.Goodbye("access-changed"))), hubFirst.state)
    expect("once", 1, hubFirst.audio.stops)
    val personFirst = Phone.live()
    personFirst.call.end(LiveCallEnd.HungUp)
    personFirst.hubSays("""{"t":"bye","reason":"access-changed"}""")
    expect("the person", ended(LiveCallEnd.HungUp), personFirst.state)
    val both = Phone.live()
    both.carrier.drop()
    both.clock.jump(700_000)
    both.call.setMuted(true)
    expect("the longer story", ended(LiveCallEnd.TooLong), both.state)
  }

  test("what was on its way opens nothing after the end") {
    for (isAnswered in listOf(false, true)) {
      val phone = Phone()
      phone.hub.isTicketHeld = true
      phone.call.prepare(42, phone.hub.access)
      if (isAnswered) {
        phone.call.answer()
        phone.call.systemActivated()
      }
      phone.call.end(LiveCallEnd.Cancelled)
      phone.hub.heldTicket?.invoke(Secret("s3cr3t-ticket"))
      phone.clock.settle()
      expect("no line $isAnswered", 0, phone.hub.carriers.size)
      expect("state", ended(LiveCallEnd.Cancelled), phone.state)
    }
    val talking = Phone.live()
    talking.call.setMuted(false)
    talking.call.end(LiveCallEnd.HungUp)
    talking.log.clear()
    talking.hub.answerTalk(TalkReply.Granted(Secret("s3cr3t-session")))
    talking.clock.advance(2000)
    expect("nothing", emptyList<String>(), talking.log)
  }

  test("nothing follows an end that happens among other due work") {
    val phone = Phone.live()
    phone.carrier.drop()
    phone.audio.events?.invoke(CallAudioEvent.Changed)
    phone.clock.jump(700_000)
    phone.call.setRoute(CallRoute.SPEAKER)
    expect("over", ended(LiveCallEnd.TooLong), phone.state)
    expect("one dial", 1, phone.hub.dials)
    expect("one stop", 1, phone.audio.stops)
  }

  test("the words of the hub that end a call") {
    val cases = listOf(
      """{"t":"ended","stream":1,"reason":"source-lost"}""" to LiveCallEnd.Hub(CallEnd.Ended("source-lost")),
      """{"t":"refused","stream":1,"command":"open","reason":"scope"}""" to LiveCallEnd.Hub(CallEnd.Refused("scope")),
    )
    for ((text, end) in cases) {
      val phone = Phone.live()
      phone.hubSays(text)
      expect(text, ended(end), phone.state)
      expect(text, 1, phone.audio.stops)
    }
    val old = Phone()
    old.call.prepare(42, old.hub.access)
    old.clock.settle()
    old.carrier.emit(CarrierEvent.Opened)
    old.hubSays("""{"t":"welcome","limits":{"streams":4},"features":["sound","talk"]}""")
    expect("too old", ended(LiveCallEnd.Hub(CallEnd.HubTooOld)), old.state)
  }
}

private fun checkLink() {
  test("a lost link is dialled again and comes back muted") {
    val phone = Phone.live()
    phone.talk()
    val first = phone.carrier
    phone.log.clear()
    first.drop()
    expect("reconnecting", LiveCallState.Reconnecting, phone.state)
    expect("muted", true, phone.call.status.isMuted)
    expect("shut", false, phone.audio.hasTap)
    expect("closed", true, "mic close" in phone.log)
    expect("the engine stays", false, "audio stop" in phone.log)
    phone.call.setMuted(false)
    expect("not taken", false, phone.audio.hasTap)
    expect("still muted", true, phone.call.status.isMuted)
    phone.clock.advance(1000)
    expect("dialled", 2, phone.hub.dials)
    expect("another carrier", false, phone.carrier === first)
    phone.greet()
    expect("opened", true, "send open" in phone.log)
    expect("not yet", LiveCallState.Reconnecting, phone.state)
    phone.hubOpens()
    expect("live", LiveCallState.Live, phone.state)
    phone.config()
    phone.sound(4)
    expect("muted", true, phone.call.status.isMuted)
    expect("no talk", false, "ask talk" in phone.log)
    phone.clock.advance(20_000)
    expect("live", LiveCallState.Live, phone.state)
    phone.talk()
    expect("tap", true, phone.audio.hasTap)
  }

  test("a link that does not come back ends the call after ten seconds") {
    val phone = Phone.live()
    phone.hub.isRefusing = true
    phone.carrier.drop()
    phone.clock.advance(9999)
    expect("reconnecting", LiveCallState.Reconnecting, phone.state)
    expect("tried", true, phone.hub.dials in 6..12)
    phone.clock.advance(1)
    expect("over", ended(LiveCallEnd.ConnectionLost), phone.state)
    expect("stopped", 1, phone.audio.stops)
  }

  test("hanging up while it reconnects") {
    val phone = Phone.live()
    phone.carrier.drop()
    phone.call.end(LiveCallEnd.HungUp)
    val dials = phone.hub.dials
    phone.clock.advance(20_000)
    expect("over", ended(LiveCallEnd.HungUp), phone.state)
    expect("no dial", dials, phone.hub.dials)
    expect("one stop", 1, phone.audio.stops)
    expect("closed", true, phone.hub.carriers.all { it.isClosed })
  }

  test("a dead line found by the ping is dialled again") {
    val phone = Phone.live()
    phone.log.clear()
    phone.sound(4)
    phone.clock.advance(31_000)
    expect("asked", true, "send ping" in phone.log)
    expect("reconnecting", LiveCallState.Reconnecting, phone.state)
    expect("dialled", 2, phone.hub.dials)
  }

  test("a link lost before the first sound is dialled again and the microphone still works") {
    val phone = Phone()
    phone.ring()
    phone.call.answer()
    phone.call.systemActivated()
    phone.carrier.drop()
    expect("connecting", LiveCallState.Connecting, phone.state)
    phone.clock.advance(1000)
    expect("dialled", 2, phone.hub.dials)
    phone.greet()
    phone.hubOpens()
    phone.config()
    phone.sound(4)
    expect("live", LiveCallState.Live, phone.state)
    phone.talk()
    expect("unmuted", false, phone.call.status.isMuted)
    expect("tap", true, phone.audio.hasTap)
  }

  test("an answer that comes before the way to the hub") {
    val phone = Phone()
    phone.call.answer()
    phone.call.systemActivated()
    phone.call.prepare(42, phone.hub.access)
    phone.greet()
    expect("opened", true, "send open" in phone.log)
    phone.hubOpens()
    phone.config()
    phone.sound(4)
    expect("live", LiveCallState.Live, phone.state)
  }

  test("a link lost while it rings is dialled again by the answer") {
    val phone = Phone()
    phone.ring()
    phone.carrier.drop()
    expect("preparing", LiveCallState.Preparing, phone.state)
    phone.clock.advance(20_000)
    expect("one dial", 1, phone.hub.dials)
    phone.call.answer()
    expect("two", 2, phone.hub.dials)
    expect("connecting", LiveCallState.Connecting, phone.state)
  }

  test("an http address goes over the channel and nothing else is dialled") {
    val plain = Phone("http://hub.test")
    plain.call.prepare(42, plain.hub.access)
    expect("channel", listOf("channel"), plain.hub.kinds)
    val secure = Phone()
    secure.call.prepare(42, secure.hub.access)
    secure.clock.settle()
    expect("socket", listOf("socket"), secure.hub.kinds)
    val neither = Phone("ws://hub.test")
    neither.call.prepare(42, neither.hub.access)
    expect("none", emptyList<String>(), neither.hub.kinds)
    expect("failed", ended(LiveCallEnd.Failed), neither.state)
  }
}

private fun checkInterruptionsAndRoutes() {
  test("an interruption stops the engine and the line stays") {
    for (isMuted in listOf(false, true)) {
      val phone = Phone.live()
      phone.talk()
      phone.call.setMuted(isMuted)
      phone.call.systemDeactivated()
      expect("stopped", 1, phone.audio.stops)
      expect("no tap", false, phone.audio.hasTap)
      val played = phone.audio.played.size
      phone.sound(5)
      expect("nothing played", played, phone.audio.played.size)
      expect("the line", false, phone.carrier.isClosed)
      phone.call.systemActivated()
      expect("started", 2, phone.audio.starts)
      expect("mute kept", isMuted, phone.call.status.isMuted)
      expect("tap", true, phone.audio.hasTap)
      phone.sound(5)
      expect("played", true, phone.audio.played.size > played)
      expect("one dial", 1, phone.hub.dials)
      phone.speak()
      expect("voice", if (isMuted) MuLaw.SILENCE else MuLaw.encode(9000), phone.voices.last().first())
    }
  }

  test("a talk that ended for silence in an interruption is asked again") {
    val phone = Phone.live()
    phone.talk()
    phone.call.systemDeactivated()
    phone.hubSays("""{"t":"talk.ended","stream":1,"reason":"silence"}""")
    expect("unmuted", false, phone.call.status.isMuted)
    phone.log.clear()
    phone.call.systemActivated()
    expect("asked", true, "ask talk" in phone.log)
  }

  test("changes in a burst rebuild the engine once and keep the connection") {
    val phone = Phone.live()
    phone.talk()
    phone.call.setMuted(true)
    repeat(3) {
      phone.audio.events?.invoke(CallAudioEvent.Changed)
      phone.clock.advance(100)
    }
    expect("not yet", 1, phone.audio.starts)
    phone.clock.advance(1000)
    expect("once", 2, phone.audio.starts)
    expect("one stop", 1, phone.audio.stops)
    expect("tap", true, phone.audio.hasTap)
    expect("muted", true, phone.call.status.isMuted)
    expect("one dial", 1, phone.hub.dials)
    expect("live", LiveCallState.Live, phone.state)
  }

  test("the route is handed to the audio") {
    val phone = Phone.live()
    phone.call.setRoute(CallRoute.SPEAKER)
    expect("route", CallRoute.SPEAKER, phone.call.status.route)
    expect("told", true, "route speaker" in phone.log)
  }
}

private fun checkRefusalsAndLimits() {
  test("a refused talk is said once and asked again by the next unmute") {
    for ((status, reason, refusal) in listOf(Triple(409, "busy", TalkRefusal.BUSY), Triple(403, "scope", TalkRefusal.NO_RIGHT))) {
      val phone = Phone.live()
      phone.call.setMuted(false)
      phone.hub.answerTalk(TalkReply.Refused(status, reason))
      expect("said", listOf(refusal), phone.refusals)
      expect("muted", true, phone.call.status.isMuted)
      val played = phone.audio.played.size
      phone.sound(5)
      phone.clock.advance(3000)
      expect("heard", true, phone.audio.played.size > played)
      expect("once", listOf(refusal), phone.refusals)
      expect("live", LiveCallState.Live, phone.state)
      phone.log.clear()
      phone.call.setMuted(false)
      expect("asked", true, "ask talk" in phone.log)
    }
  }

  test("a person who may not talk is told and no microphone is opened") {
    for (isEarly in listOf(false, true)) {
      val phone = Phone()
      phone.ring()
      if (isEarly) phone.call.setMuted(false)
      phone.call.answer()
      phone.call.systemActivated()
      phone.hubOpens(canTalk = false)
      if (!isEarly) phone.call.setMuted(false)
      expect("said $isEarly", listOf(TalkRefusal.NO_RIGHT), phone.refusals)
      expect("muted", true, phone.call.status.isMuted)
      expect("no tap", false, phone.audio.hasTap)
    }
  }

  test("a new sound config in the middle of the call") {
    val phone = Phone.live()
    phone.config(16_000, 2)
    phone.log.clear()
    phone.sound(5, 2)
    expect("rates", listOf(32_000, 16_000), phone.audio.rates)
    expect("played", true, phone.count("play 2") > 2)
    expect("live", LiveCallState.Live, phone.state)
  }

  test("ten minutes end the call") {
    val phone = Phone.live()
    phone.carrier.pongs = true
    phone.clock.advance(599_000 - phone.clock.now)
    expect("live", LiveCallState.Live, phone.state)
    phone.clock.advance(2000)
    expect("over", ended(LiveCallEnd.TooLong), phone.state)
    expect("stopped", 1, phone.audio.stops)
  }

  test("sound that waited while the phone slept is not played") {
    val phone = Phone.live()
    val played = phone.audio.played.size
    phone.send(3)
    expect("waiting", played, phone.audio.played.size)
    phone.clock.jump(8000)
    phone.call.setMuted(true)
    expect("dropped", played, phone.audio.played.size)
    expect("live", LiveCallState.Live, phone.state)
    phone.sound(4)
    expect("again", true, phone.audio.played.size > played)
  }

  test("a jump past the ten minutes ends the call at the next word") {
    val phone = Phone.live()
    phone.clock.jump(3_600_000)
    phone.sound(1)
    expect("over", ended(LiveCallEnd.TooLong), phone.state)
  }

  test("a jump before the activation does not play late") {
    val phone = Phone()
    phone.ring()
    phone.call.answer()
    phone.clock.jump(5000)
    phone.call.systemActivated()
    expect("over", ended(LiveCallEnd.AudioUnavailable), phone.state)
    expect("never", 0, phone.audio.starts)
  }

  test("no secret is in anything the call says") {
    val phone = Phone.live()
    phone.talk()
    val printed = "${phone.call} ${phone.call.status} ${phone.hub.access} ${phone.news}"
    expect("no secret", false, "s3cr3t" in printed)
  }
}

private fun checkReopen() {
  val lost = """{"t":"ended","stream":1,"reason":"source-lost","fallback":false}"""

  test("a source that is lost is opened again on the same line after a while") {
    val phone = Phone.live()
    phone.talk()
    phone.hubSays(lost)
    expect("reconnecting", LiveCallState.Reconnecting, phone.state)
    expect("muted", true, phone.call.status.isMuted)
    expect("the microphone is shut meanwhile", false, phone.audio.hasTap)
    expect("open line", false, phone.carrier.isClosed)
    expect("not at once", 1, phone.count("send open"))
    phone.clock.advance(CallLine.REOPEN_AFTER_MS)
    expect("again", 2, phone.count("send open"))
    expect("no new line", 1, phone.hub.carriers.size)
    expect("a stream number is used once", 2, phone.opened.last())
    phone.hubSays("""{"t":"opened","stream":2,"audio":true,"talk":true}""")
    phone.config(stream = 2)
    phone.sound(4, stream = 2)
    expect("live", LiveCallState.Live, phone.state)
    expect("it comes back muted", true, phone.call.status.isMuted)
  }

  test("nothing said while the source is away opens the microphone") {
    val phone = Phone.live()
    phone.hubSays(lost)
    phone.call.setMuted(false)
    expect("no tap", false, phone.audio.hasTap)
    expect("muted", true, phone.call.status.isMuted)
    expect("no talk", false, "ask talk" in phone.log)
  }

  test("an open that is refused meanwhile is tried again and only so often") {
    val phone = Phone.live()
    phone.hubSays(lost)
    var tries = 0
    while (phone.state == LiveCallState.Reconnecting && tries < 20) {
      phone.clock.advance(CallLine.REOPEN_AFTER_MS)
      tries += 1
      phone.hubSays("""{"t":"refused","stream":${phone.opened.last()},"command":"open","reason":"source-unavailable"}""")
    }
    expect("opens", 1 + CallLine.REOPEN_MAX, phone.count("send open"))
    expect("over", ended(LiveCallEnd.Hub(CallEnd.Refused("source-unavailable"))), phone.state)
  }

  test("a source that does not come back ends the call") {
    val phone = Phone.live()
    phone.hubSays(lost)
    repeat(12) { if (phone.state == LiveCallState.Reconnecting) phone.clock.advance(CallLine.REOPEN_AFTER_MS) }
    expect("over", ended(LiveCallEnd.ConnectionLost), phone.state)
  }

  test("a source lost with a fallback still ends the call") {
    val phone = Phone.live()
    phone.hubSays("""{"t":"ended","stream":1,"reason":"source-lost","fallback":true}""")
    expect("over", ended(LiveCallEnd.Hub(CallEnd.Ended("source-lost"))), phone.state)
  }
}
