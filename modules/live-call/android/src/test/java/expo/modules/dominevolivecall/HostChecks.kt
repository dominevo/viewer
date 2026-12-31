package expo.modules.dominevolivecall

private val door = HostRing("cid-1", 42, "Door", 30_000)
private val gate = HostRing("cid-2", 7, "Gate", 30_000)

private class Line(val log: MutableList<String>, val callId: String) : SystemCall {
  var answered: ((Boolean) -> Unit)? = null
  val routes = mutableListOf<Endpoint>()

  override fun answer(done: (Boolean) -> Unit) {
    answered = done
  }

  override fun disconnect(how: HostEnd) {
    log.add("disconnect $callId ${how.name}")
  }

  override fun route(endpoint: Endpoint) {
    routes.add(endpoint)
  }
}

/** The phone around the host: its notification, its call layer, its service and the hub behind a handed pass. */
private class Handset : RingPlatform {
  val log = mutableListOf<String>()
  val clock = FakeClock()
  override var canCarry = true
  override var isChosen = true
  var isShown = true
  override var mayRecord = true
  override var isAppVisible = false
  /** `verb hubKey` of every question about a ring's pass. */
  val passAsked = mutableListOf<String>()
  var answered: String? = null
  val askedWithMicrophone = mutableListOf<Boolean>()
  val ended = EndedRings { clock.now }
  lateinit var mayOpenMicrophone: () -> Boolean
  var grant: ForegroundGrant? = ForegroundGrant.FULL
  var granting: ((ForegroundGrant) -> Unit)? = null
  val lines = mutableMapOf<String, Line>()
  val events = mutableMapOf<String, SystemCallEvents>()
  val emitted = mutableListOf<Pair<String, Map<String, Any>>>()
  val audios = mutableListOf<FakeAudio>()
  val carriers = mutableListOf<FakeCarrier>()
  val requests = mutableListOf<HubHttpRequest>()
  val warned = mutableListOf<String>()
  override var isScreenLocked = false
  val failures = mutableListOf<CallFailure>()

  override fun showFailure(ring: HostRing, failure: CallFailure) {
    log.add("failure ${ring.callId}")
    failures.add(failure)
  }

  val host = RingHost(this, ended) { system, mayOpen ->
    mayOpenMicrophone = mayOpen
    DoorbellCalls(
      queue = clock,
      isChosen = { isChosen },
      makeAudio = { FakeAudio(log).also(audios::add) },
      carriers = CarrierMakers(socket = { _, _ -> line() }, channel = { line() }),
      passes = { verb, ring, answered ->
        passAsked.add("${verb.name} ${ring.hubKey}")
        answered(null, ByteArray(0), null)
      },
      send = { request, answered ->
        requests.add(request)
        if (request.url.endsWith("/session")) {
          answered(201, """{"sid":"sid-s3cr3t"}""".toByteArray())
        } else {
          answered(200, """{"result":{"data":{"json":{"ticket":"tkt-s3cr3t"}}}}""".toByteArray())
        }
      },
      system = system,
      log = { line, camera -> warned.add("$camera $line") },
    )
  }

  private fun line(): Carrier = FakeCarrier(log).also(carriers::add)

  override fun onMain(run: () -> Unit) = clock.soon(run)
  override fun after(ms: Long, run: () -> Unit) = clock.after(ms, run)

  override fun showRinging(ring: HostRing): Boolean {
    log.add("show ${ring.callId}")
    return isShown
  }

  override fun stopRinging(ring: HostRing) {
    log.add("quiet ${ring.callId}")
  }

  override fun addToSystem(ring: HostRing, events: SystemCallEvents): SystemCall {
    this.events[ring.callId] = events
    return Line(log, ring.callId).also { lines[ring.callId] = it }
  }

  override fun answeredCall(): String? = answered

  override fun forgetAnswer() {
    answered = null
  }

  override fun startForeground(ring: HostRing, withMicrophone: Boolean, done: (ForegroundGrant) -> Unit) {
    askedWithMicrophone.add(withMicrophone)
    log.add("foreground ${ring.callId}")
    granting = done
    grant?.let(done)
  }

  override fun stopForeground() {
    log.add("foreground stop")
  }

  override fun ended(ring: HostRing, cause: String, wasAnswered: Boolean) {
    log.add("ended ${ring.callId} $cause $wasAnswered")
  }

  override fun emit(event: String, body: Map<String, Any>) {
    emitted.add(event to body)
  }

  override fun warn(line: String, camera: Int) {
    warned.add("$camera $line")
  }

  fun settle() = clock.settle()
  fun count(line: String): Int = log.count { it == line }
  fun states(callId: String = "cid-1") = emitted.filter { it.first == "onRingCall" && it.second["callId"] == callId }
  val last: Map<String, Any> get() = states().last().second

  /** The ring, the pass handed in by JavaScript and a greeted line. */
  fun ringing(ring: HostRing = door) {
    host.ring(ring)
    settle()
    expect("taken", null, host.handPass(ring.callId, "https://hub.test", "tok-s3cr3t", ring.camera, 600_000))
    settle()
    val line = carriers.last()
    line.emit(CarrierEvent.Opened)
    line.emit(CarrierEvent.Text("""{"t":"welcome","limits":{"streams":4},"features":["sound","talk","sound-only"]}"""))
    settle()
  }

  fun answer(callId: String = "cid-1", isTaken: Boolean = true) {
    host.answer(callId, fromScreen = true)
    settle()
    lines[callId]?.answered?.invoke(isTaken)
    settle()
  }

  fun hear() {
    val line = carriers.last()
    line.emit(CarrierEvent.Text("""{"t":"opened","stream":1,"audio":true,"talk":true}"""))
    line.emit(CarrierEvent.Bytes(hubBytes(MediaKind.AUDIO_CONFIG, 1, 0, configPayload(), 1)))
    repeat(5) {
      line.emit(CarrierEvent.Bytes(hubBytes(MediaKind.AUDIO_FRAME, 1, clock.now, byteArrayOf(1, 0), 1)))
      clock.advance(32)
    }
    clock.advance(100)
  }

  fun live() {
    ringing()
    answer()
    hear()
  }

  fun talk() {
    host.setMuted("cid-1", false)
    settle()
    carriers.last().emit(CarrierEvent.Text("""{"t":"talk.started","stream":1}"""))
    clock.advance(LiveCall.UNMUTE_GUARD_MS)
  }
}

internal fun checkRingHost() {
  checkRingAndAnswer()
  checkRefusedService()
  checkTwoCalls()
  checkRoutes()
  checkSystemMute()
  checkScreens()
  checkProductionWiring()
  checkEndedRings()
  checkPushedRings()
  checkFailures()
}

private fun checkFailures() {
  fun unconnected(isAppVisible: Boolean, isScreenLocked: Boolean): Handset {
    val phone = Handset()
    phone.isAppVisible = isAppVisible
    phone.isScreenLocked = isScreenLocked
    phone.host.ring(door)
    phone.settle()
    // As the app keeps it for JavaScript.
    phone.answered = "cid-1"
    phone.answer()
    phone.clock.advance(8000)
    phone.settle()
    return phone
  }

  test("an answered call that cannot connect is told by one notification, with no screen of the app") {
    val phone = unconnected(isAppVisible = false, isScreenLocked = false)
    expect("posted", listOf(CallFailure.NOT_CONNECTED), phone.failures)
    expect("said", "not-connected", phone.last["failure"])
    expect("the page is not told of the notice: it stays either way", false, "notified" in phone.last)
    expect("the answer is dropped: the tap opens the camera", null, phone.answered)
  }

  test("behind the lock it is a notification too") {
    expect("posted", 1, unconnected(isAppVisible = true, isScreenLocked = true).failures.size)
  }

  test("with the app on screen it is the screen's to say") {
    val phone = unconnected(isAppVisible = true, isScreenLocked = false)
    expect("nothing posted", 0, phone.failures.size)
    expect("said", "not-connected", phone.last["failure"])
    expect("the answer is kept until the app has read it", "cid-1", phone.answered)
    expect("nothing left on", 1, phone.count("foreground stop"))
  }

  test("a call that was heard and lost says so") {
    val phone = Handset()
    phone.live()
    phone.carriers.last().emit(CarrierEvent.Ended(CarrierEnd.Failed))
    phone.settle()
    phone.clock.advance(60_000)
    phone.settle()
    expect("posted", listOf(CallFailure.LOST), phone.failures)
  }

  test("a hang-up, and a ring taken back, are no failure") {
    val hung = Handset()
    hung.live()
    hung.host.hangUp("cid-1")
    hung.settle()
    expect("hung up", 0, hung.failures.size)
    val taken = Handset()
    taken.host.ring(door)
    taken.settle()
    taken.host.cancel("cid-1", isAnsweredElsewhere = false)
    taken.settle()
    expect("taken back", 0, taken.failures.size)
  }

  test("the ten minutes and another call are no failure") {
    expect("none", listOf(null, null, null, null, null), listOf(
      CallFailure.of(LiveCallEnd.TooLong, true), CallFailure.of(LiveCallEnd.Interrupted, true),
      CallFailure.of(LiveCallEnd.HungUp, false), CallFailure.of(LiveCallEnd.Cancelled, false),
      CallFailure.of(LiveCallEnd.Hub(CallEnd.HungUp), true),
    ))
    expect("some", listOf(CallFailure.NOT_CONNECTED, CallFailure.LOST), listOf(
      CallFailure.of(LiveCallEnd.AudioUnavailable, false), CallFailure.of(LiveCallEnd.Hub(CallEnd.Goodbye("x")), true),
    ))
  }
}

private fun checkPushedRings() {
  test("a ring of a registration asks its own pass, and says that it was answered") {
    val phone = Handset()
    phone.host.ring(door.copy(hubKey = "home"))
    phone.settle()
    expect("asked", listOf("GET home"), phone.passAsked)
    phone.answer()
    expect("answered", listOf("GET home", "ANSWERED home"), phone.passAsked)
  }

  test("the hub's cancel ends a ringing call, and not one this phone answered") {
    val phone = Handset()
    phone.host.ring(door)
    phone.settle()
    expect("taken", true, phone.host.cancel("cid-1", isAnsweredElsewhere = true))
    phone.settle()
    expect("gone", false, phone.host.isNative("cid-1"))
    expect("told to the system", 1, phone.count("disconnect cid-1 REMOTE"))
    expect("unknown", false, phone.host.cancel("cid-9", isAnsweredElsewhere = false))

    val answered = Handset()
    answered.host.ring(door)
    answered.settle()
    answered.answer()
    expect("ours", true, answered.host.cancel("cid-1", isAnsweredElsewhere = false))
    answered.settle()
    expect("kept", true, answered.host.isNative("cid-1"))
  }

  test("an answer with no screen of the app only listens until the app is opened") {
    val phone = Handset()
    phone.host.ring(door)
    phone.settle()
    phone.grant = ForegroundGrant.LISTEN_ONLY
    phone.events.getValue("cid-1").onAnswer()
    phone.settle()
    expect("no microphone asked", listOf(false), phone.askedWithMicrophone)
    expect("none held", false, phone.host.hasMicrophone)
    phone.grant = ForegroundGrant.FULL
    phone.host.appVisible()
    phone.settle()
    expect("asked once the app is up", listOf(false, true), phone.askedWithMicrophone)
    expect("held", true, phone.host.hasMicrophone)
    phone.host.appVisible()
    phone.settle()
    expect("once", 2, phone.askedWithMicrophone.size)

    val up = Handset()
    up.isAppVisible = true
    up.host.ring(door)
    up.settle()
    up.events.getValue("cid-1").onAnswer()
    up.settle()
    expect("a headset with the app on screen", listOf(true), up.askedWithMicrophone)
  }
}

private fun checkRingAndAnswer() {
  test("with webrtc or nothing stored the phone is not touched") {
    for (case in listOf("webrtc", "nothing", "old")) {
      var stored: String? = if (case == "webrtc") "webrtc" else null
      val choice = LiveProtocolChoice({ stored }, { stored = it })
      val phone = Handset()
      phone.isChosen = choice.isHub
      if (case == "old") {
        phone.isChosen = true
        phone.canCarry = false
      }
      expect(case, null, phone.host.ring(door))
      phone.settle()
      expect("$case untouched", emptyList<String>(), phone.log)
      expect("$case no audio", 0, phone.audios.size)
      expect("$case not ours", false, phone.host.isNative("cid-1"))
    }
  }

  test("only the two protocols are stored") {
    var stored: String? = null
    val choice = LiveProtocolChoice({ stored }, { stored = it })
    expect("refused", false, choice.set("http"))
    expect("nothing", null, stored)
    expect("hub", true, choice.set("hub") && choice.isHub)
    expect("back", true, choice.set("webrtc") && !choice.isHub)
  }

  test("nothing is played or recorded before the answer and both the system and the service") {
    val phone = Handset()
    phone.grant = null
    phone.ringing()
    phone.host.setMuted("cid-1", false)
    phone.hear()
    expect("rings", 0, phone.audios[0].starts)
    phone.answer()
    expect("no service yet", 0, phone.audios[0].starts)
    expect("no microphone", false, phone.host.hasMicrophone)
    phone.granting?.invoke(ForegroundGrant.FULL)
    phone.settle()
    expect("started", 1, phone.audios[0].starts)
    expect("muted", 0, phone.audios[0].opens)
    expect("microphone", true, phone.host.hasMicrophone)

    val other = Handset()
    other.ringing()
    other.host.answer("cid-1")
    other.settle()
    expect("the system has not taken it", 0, other.audios[0].starts)
  }

  test("a ring that is not shown is let go of") {
    val phone = Handset()
    phone.isShown = false
    expect("not shown", false, phone.host.ring(door))
    phone.settle()
    expect("gone", false, phone.host.isNative("cid-1"))
    expect("not registered", 0, phone.lines.size)
  }

  test("a ring nobody answers ends as missed") {
    val phone = Handset()
    phone.ringing()
    phone.clock.advance(30_000)
    expect("missed", 1, phone.count("disconnect cid-1 MISSED"))
    expect("said", 1, phone.count("ended cid-1 timeout false"))
    expect("closed", true, phone.carriers[0].isClosed)
  }

  test("a decline ends the call and opens nothing") {
    val phone = Handset()
    phone.ringing()
    phone.host.hangUp("cid-1")
    phone.settle()
    expect("rejected", 1, phone.count("disconnect cid-1 REJECTED"))
    expect("said", 1, phone.count("ended cid-1 declined false"))
    expect("no audio", 0, phone.audios[0].starts)
    expect("state", "ended", phone.last["state"])
    expect("kept for JavaScript", "ended", phone.host.state("cid-1")?.get("state"))
  }
}

private fun checkRefusedService() {
  test("the service is asked without the microphone when it is refused with it") {
    for (refusal in listOf(SecurityException(), IllegalStateException())) {
      val asked = mutableListOf<Boolean>()
      val grant = startTyped(true) { withMicrophone ->
        asked.add(withMicrophone)
        if (withMicrophone) throw refusal
      }
      expect("$refusal", ForegroundGrant.LISTEN_ONLY, grant)
      expect("$refusal", listOf(true, false), asked)
      expect("$refusal both", ForegroundGrant.REFUSED, startTyped(true) { throw refusal })
    }
    val asked = mutableListOf<Boolean>()
    expect("no permission", ForegroundGrant.LISTEN_ONLY, startTyped(false) { asked.add(it) })
    expect("never with", listOf(false), asked)
    expect("full", ForegroundGrant.FULL, startTyped(true) {})
  }

  test("a refused service ends the call and says which") {
    val phone = Handset()
    phone.grant = ForegroundGrant.REFUSED
    phone.ringing()
    phone.answer()
    expect("ended", "no-audio", phone.last["end"])
    expect("told the system", 1, phone.count("disconnect cid-1 LOCAL"))
    expect("warned", true, "42 ring: the call's service was refused" in phone.warned)
    expect("no audio", 0, phone.audios[0].starts)
    expect("free", false, phone.host.isNative("cid-1"))
  }

  test("without the microphone the call listens and says so") {
    val phone = Handset()
    phone.grant = ForegroundGrant.LISTEN_ONLY
    phone.ringing()
    phone.answer()
    phone.audios[0].microphone = MicrophoneStart.DENIED
    phone.hear()
    expect("live", "live", phone.last["state"])
    expect("said at once", true, phone.last["microphoneDenied"])
    expect("heard", true, phone.audios[0].played.isNotEmpty())
    expect("no microphone", false, phone.host.hasMicrophone)
    expect("warned", true, phone.warned.any { "listens only" in it })
  }

  test("a system that will not have the call ends it at the answer") {
    for (isLate in listOf(false, true)) {
      val phone = Handset()
      phone.ringing()
      if (!isLate) phone.events.getValue("cid-1").onFailed()
      phone.settle()
      expect("keeps ringing", true, phone.host.isNative("cid-1"))
      if (isLate) phone.answer(isTaken = false) else phone.answer()
      expect("ended $isLate", "no-audio", phone.last["end"])
      expect("no audio $isLate", 0, phone.audios[0].starts)
      expect("free $isLate", false, phone.host.isNative("cid-1"))
    }
  }

  test("hung up while the service is on its way opens nothing") {
    val phone = Handset()
    phone.grant = null
    phone.ringing()
    phone.answer()
    phone.host.hangUp("cid-1")
    phone.settle()
    phone.granting?.invoke(ForegroundGrant.FULL)
    phone.lines.getValue("cid-1").answered?.invoke(true)
    phone.settle()
    expect("no audio", 0, phone.audios[0].starts)
    expect("no microphone", false, phone.host.hasMicrophone)
    expect("the late service is stopped", true, phone.count("foreground stop") >= 2)
    expect("nothing opened", false, "send open" in phone.log && phone.log.indexOf("send open") > phone.log.indexOf("ended cid-1 hangup true"))
  }
}

private fun checkTwoCalls() {
  test("answering a second ring ends the first once and releases the microphone once") {
    val phone = Handset()
    phone.live()
    phone.talk()
    phone.ringing(gate)
    phone.answer("cid-2")
    expect("ended once", 1, phone.count("ended cid-1 hangup true"))
    expect("released once", 1, phone.count("mic close"))
    expect("stopped once", 1, phone.audios[0].stops)
    expect("the second is on", 1, phone.audios[1].starts)
    phone.host.hangUp("cid-1")
    phone.settle()
    expect("still once", 1, phone.count("ended cid-1 hangup true"))
  }

  test("a phone call during the call ends it once") {
    for (first in listOf("inactive", "disconnect")) {
      val phone = Handset()
      phone.live()
      phone.talk()
      val events = phone.events.getValue("cid-1")
      if (first == "inactive") events.onInactive() else events.onDisconnect()
      phone.settle()
      events.onInactive()
      events.onDisconnect()
      phone.settle()
      expect("$first ended", 1, phone.log.count { it.startsWith("ended cid-1") })
      expect("$first told", 1, phone.log.count { it.startsWith("disconnect cid-1") })
      expect("$first microphone", 1, phone.count("mic close"))
      expect("$first audio", 1, phone.audios[0].stops)
      expect("$first service", 1, phone.count("foreground stop"))
    }
  }

  test("the answer from the system and from the notification is one answer") {
    val phone = Handset()
    phone.ringing()
    phone.answer()
    phone.events.getValue("cid-1").onAnswer()
    phone.settle()
    expect("one service", 1, phone.count("foreground cid-1"))
    expect("no such ring", false, phone.host.answer("cid-9"))
  }
}

private fun checkRoutes() {
  test("a headset in or out and Bluetooth keep the connection") {
    val phone = Handset()
    phone.live()
    val events = phone.events.getValue("cid-1")
    val line = phone.lines.getValue("cid-1")
    val built = listOf(Endpoint.EARPIECE, Endpoint.SPEAKER)
    events.onEndpoints(Endpoint.EARPIECE, built)
    events.onEndpoints(Endpoint.SPEAKER, built + Endpoint.WIRED)
    events.onEndpoints(Endpoint.WIRED, built + Endpoint.WIRED + Endpoint.BLUETOOTH)
    events.onEndpoints(Endpoint.BLUETOOTH, built)
    // The person's own pick in the system's screen: the same ways, so nothing is asked.
    events.onEndpoints(Endpoint.EARPIECE, built)
    phone.settle()
    expect(
      "routes", listOf(Endpoint.SPEAKER, Endpoint.WIRED, Endpoint.BLUETOOTH, Endpoint.SPEAKER), line.routes.toList(),
    )
    expect("one line", 1, phone.carriers.size)
    expect("open", false, phone.carriers[0].isClosed)
    expect("live", "live", phone.last["state"])
    events.onEndpoints(Endpoint.BLUETOOTH, built + Endpoint.BLUETOOTH)
    phone.host.setRoute("cid-1", "speaker")
    phone.settle()
    expect("chosen", Endpoint.SPEAKER, line.routes.last())
    expect("said", "speaker", phone.last["route"])
    phone.host.setRoute("cid-1", "earpiece")
    phone.settle()
    expect("not a word of the app", "speaker", phone.last["route"])
  }
}

/** The person unmutes, in the app. */
private fun Handset.unmute(callId: String = "cid-1") {
  host.setMuted(callId, false)
  settle()
}

private fun Handset.systemSays(isMuted: Boolean, callId: String = "cid-1") {
  events.getValue(callId).onMuted(isMuted)
  settle()
}

private fun checkSystemMute() {
  test("a muted system at the start that is cleared opens no microphone") {
    val phone = Handset()
    phone.live()
    phone.systemSays(true)
    phone.systemSays(false)
    expect("muted", true, phone.last["muted"])
    expect("never opened", 0, phone.audios[0].opens)
  }

  test("a system that was never muted opens no microphone") {
    val phone = Handset()
    phone.live()
    phone.systemSays(false)
    expect("muted", true, phone.last["muted"])
    expect("never opened", 0, phone.audios[0].opens)
  }

  test("the system's mute closes the person's microphone and its release opens it again") {
    val phone = Handset()
    phone.live()
    phone.unmute()
    phone.systemSays(true)
    expect("closed", true, phone.last["muted"])
    phone.systemSays(false)
    expect("open again", false, phone.last["muted"])
  }

  test("a mute by the person after the system's cancels the memory") {
    val phone = Handset()
    phone.live()
    phone.unmute()
    phone.systemSays(true)
    phone.host.setMuted("cid-1", true)
    phone.systemSays(false)
    expect("closed", true, phone.last["muted"])
  }

  test("a link lost under the system's mute cancels the memory") {
    val phone = Handset()
    phone.live()
    phone.unmute()
    phone.systemSays(true)
    phone.carriers.last().drop()
    phone.clock.advance(1100)
    val line = phone.carriers.last()
    line.emit(CarrierEvent.Opened)
    line.emit(CarrierEvent.Text("""{"t":"welcome","limits":{"streams":4},"features":["sound","talk","sound-only"]}"""))
    line.emit(CarrierEvent.Text("""{"t":"opened","stream":1,"audio":true,"talk":true}"""))
    phone.settle()
    expect("back", "live", phone.last["state"])
    phone.systemSays(false)
    expect("closed", true, phone.last["muted"])
  }

  test("nothing of the system's mute is carried to the next call") {
    val phone = Handset()
    phone.live()
    phone.unmute()
    phone.systemSays(true)
    phone.host.hangUp("cid-1")
    phone.settle()
    phone.ringing(gate)
    phone.answer("cid-2")
    phone.hear()
    phone.systemSays(false, "cid-2")
    expect("muted", true, phone.states("cid-2").last().second["muted"])
    expect("never opened", 0, phone.audios[1].opens)
  }
}

private fun checkScreens() {
  test("the call depends on no screen and the notification hangs it up") {
    for (how in listOf("notification", "service")) {
      val phone = Handset()
      phone.live()
      phone.clock.advance(5000)
      expect("on", "live", phone.last["state"])
      if (how == "notification") phone.host.hangUp("cid-1") else phone.host.serviceGone()
      phone.settle()
      expect("$how ended", "hung-up", phone.last["end"])
      expect("$how service", 1, phone.count("foreground stop"))
      expect("$how audio", 1, phone.audios[0].stops)
    }
  }

  test("a silenced microphone is said in the state") {
    val phone = Handset()
    phone.live()
    phone.talk()
    expect("absent", null, phone.last["microphoneSilenced"])
    phone.audios[0].events?.invoke(CallAudioEvent.Silenced(true))
    phone.settle()
    expect("said", true, phone.last["microphoneSilenced"])
  }

  test("the state has the names of the iPhone") {
    val phone = Handset()
    phone.live()
    expect(
      "keys", setOf("callId", "deviceId", "state", "muted", "route", "microphoneDenied", "sound", "needsPass", "tellsHub"), phone.last.keys,
    )
  }

  test("a handed pass with no token or a public http address is refused") {
    val phone = Handset()
    phone.host.ring(door)
    phone.settle()
    expect("token", "token", phone.host.handPass("cid-1", "https://hub.test", "", 42, 600_000))
    expect("host", "host", phone.host.handPass("cid-1", "http://hub.example.com", "t", 42, 600_000))
    phone.settle()
    expect("no line", 0, phone.carriers.size)
  }

  test("a handed pass of another camera is refused to the app") {
    val phone = Handset()
    phone.host.ring(door)
    phone.settle()
    expect("camera", "camera", phone.host.handPass("cid-1", "https://hub.test", "t", 7, 600_000))
    phone.settle()
    expect("no line", 0, phone.carriers.size)
  }

  test("no pass ticket talk session or offer is in an event, a log or a notification") {
    val phone = Handset()
    phone.live()
    phone.talk()
    phone.host.handPass("cid-1", "http://hub.example.com", "tok-s3cr3t", 42, 600_000)
    phone.host.hangUp("cid-1")
    phone.settle()
    val said = phone.log + phone.warned + phone.emitted.map { "$it" } + "${phone.host.state("cid-1")}" + "$door"
    expect("nowhere", emptyList<String>(), said.filter { "s3cr3t" in it })
  }
}

private fun checkProductionWiring() {
  test("the audio may open the microphone only with the permission and the service that holds it") {
    val phone = Handset()
    phone.ringing()
    expect("no service yet", false, phone.mayOpenMicrophone())
    phone.answer()
    expect("held", true, phone.mayOpenMicrophone())
    phone.mayRecord = false
    expect("permission taken back", false, phone.mayOpenMicrophone())
    phone.mayRecord = true
    phone.host.hangUp("cid-1")
    phone.settle()
    expect("over", false, phone.mayOpenMicrophone())

    val other = Handset()
    other.grant = ForegroundGrant.LISTEN_ONLY
    other.ringing()
    other.answer()
    expect("a service without it", false, other.mayOpenMicrophone())
  }

  test("the service is asked for the microphone only when the phone may record") {
    for (allowed in listOf(true, false)) {
      val phone = Handset()
      phone.mayRecord = allowed
      phone.ringing()
      phone.answer()
      expect("$allowed", listOf(allowed), phone.askedWithMicrophone)
    }
  }

  test("the end of a call forgets its own answer kept for JavaScript and no other") {
    for ((kept, left) in listOf("cid-1" to null, "cid-9" to "cid-9")) {
      val phone = Handset()
      phone.live()
      phone.answered = kept
      phone.host.hangUp("cid-1")
      phone.settle()
      expect(kept, left, phone.answered)
    }
  }
}

private fun checkEndedRings() {
  test("a ring that is over does not ring and is not answered again until it expires") {
    for (how in listOf("declined", "timeout", "refused")) {
      val phone = Handset()
      if (how == "refused") phone.grant = ForegroundGrant.REFUSED
      phone.ringing()
      var told = 0
      phone.ended.watch("cid-1") { told += 1 }
      when (how) {
        "declined" -> phone.host.hangUp("cid-1")
        "timeout" -> phone.clock.advance(30_000)
        else -> phone.answer()
      }
      phone.settle()
      expect("$how told", 1, told)
      if (how == "timeout") continue
      expect("$how not shown", false, phone.host.ring(door))
      expect("$how not answered", false, phone.host.answer("cid-1"))
      expect("$how one notification", 1, phone.count("show cid-1"))
      phone.clock.advance(30_000)
      expect("$how after its expiry", true, phone.host.ring(door))
    }
  }
}
