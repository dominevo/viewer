package expo.modules.dominevolivecall

internal class Question(val verb: CallLiveVerb, val callId: String, val answer: (Int?, ByteArray, String?) -> Unit)

/**
 * The system's call layer, the hub and the phone around the owner of doorbell calls. What happens is one list, in the
 * order it happened.
 */
internal class Desk : CallSystem {
  companion object {
    val first = DoorbellRing("cid-1", 42, "slot")

    fun pass(camera: Int = 42, hubBase: String = "https://hub.test"): ByteArray =
      """{"deviceId":$camera,"talk":true,"token":"tok-s3cr3t","expiresAt":1,"hubBase":"$hubBase"}""".toByteArray()
  }

  val log = mutableListOf<String>()
  val clock = FakeClock()
  var isChosen = true
  val audios = mutableListOf<FakeAudio>()
  val carriers = mutableListOf<FakeCarrier>()
  val states = mutableListOf<DoorbellState>()
  val lines = mutableListOf<String>()
  /** The questions about a pass that wait for their answer. */
  val questions = mutableListOf<Question>()
  val asked = mutableListOf<String>()
  val requests = mutableListOf<HubHttpRequest>()
  val offers = mutableListOf<(Secret) -> Unit>()
  /** What the hub answers to a request for a ticket; `null`: no answer. */
  var ticketStatus: Int? = 200
  val tickets get() = requests.filter { it.url.endsWith("auth.mintSocketTicket") }
  /** Holds the hub's answers to the requests made with a pass. */
  var isHolding = false
  private val held = mutableListOf<() -> Unit>()

  val calls = DoorbellCalls(
    queue = clock,
    isChosen = { isChosen },
    makeAudio = { FakeAudio(log).also(audios::add) },
    carriers = CarrierMakers(socket = { _, _ -> make(null) }, channel = { ask -> make(ask) }),
    passes = { verb, ring, answer ->
      asked.add("${verb.name.lowercase()} ${ring.callId}")
      log.add("pass ${verb.name.lowercase()}")
      questions.add(Question(verb, ring.callId, answer))
    },
    send = { request, answered ->
      requests.add(request)
      val answer = { serve(request, answered) }
      if (isHolding) held.add(answer) else answer()
    },
    system = this,
    log = { line, camera -> lines.add("$camera $line") },
  )

  private fun make(ask: AskHub?): Carrier {
    val carrier = FakeCarrier(log)
    carriers.add(carrier)
    if (ask != null) offers.add { offer -> ask.ask(offer) {} }
    return carrier
  }

  private fun serve(request: HubHttpRequest, answered: (Int?, ByteArray) -> Unit) {
    if (request.url.endsWith("auth.mintSocketTicket") && ticketStatus != 200) return answered(ticketStatus, ByteArray(0))
    val body = when {
      request.url.endsWith("auth.mintSocketTicket") -> """{"result":{"data":{"json":{"ticket":"tkt-s3cr3t","expiresAt":1}}}}"""
      request.url.endsWith("auth.openMediaChannel") -> """{"result":{"data":{"json":{"answer":"answer-s3cr3t"}}}}"""
      else -> return answered(201, """{"sid":"sid-s3cr3t"}""".toByteArray())
    }
    answered(200, body.toByteArray())
  }

  fun release() {
    isHolding = false
    val waiting = held.toList()
    held.clear()
    waiting.forEach { it() }
    clock.settle()
  }

  override fun end(callId: String, how: SystemCallEnd) {
    log.add("system end ${how.name.lowercase()}")
  }

  override fun state(state: DoorbellState) {
    states.add(state)
  }

  override fun talkRefused(ring: DoorbellRing, reason: TalkRefusal) {
    log.add("talk refused ${reason.name}")
  }

  // ── What happens ───────────────────────────────────────────────────────────

  fun ring(ring: DoorbellRing = first) {
    calls.ring(ring) { log.add("report") }
    clock.settle()
  }

  /** Answers the oldest question of a ring that waits. */
  fun reply(
    verb: CallLiveVerb = CallLiveVerb.GET, status: Int? = 200, body: ByteArray = pass(), callId: String = "cid-1",
  ) {
    val question = questions.firstOrNull { it.verb == verb && it.callId == callId }
      ?: error("nobody asked $verb")
    questions.remove(question)
    question.answer(status, body, "https://asked.test")
    clock.settle()
  }

  fun greet(carrier: Int = 0, features: String = """"sound","talk","sound-only"""") {
    carriers[carrier].emit(CarrierEvent.Opened)
    carriers[carrier].emit(CarrierEvent.Text("""{"t":"welcome","limits":{"streams":4},"features":[$features]}"""))
    clock.settle()
  }

  /** The ring, its pass and its line. */
  fun ringing(ring: DoorbellRing = first) {
    ring(ring)
    reply(callId = ring.callId, body = pass(camera = ring.camera))
    greet(carriers.size - 1)
  }

  fun answer(ring: DoorbellRing = first) {
    calls.answer(ring.callId) { log.add(if (it) "fulfil" else "fail") }
    clock.settle()
  }

  fun activate(): Boolean = calls.activated().also { clock.settle() }

  fun deactivate() {
    calls.deactivated()
    clock.settle()
  }

  fun end(how: RingEnd, ring: DoorbellRing = first) {
    calls.end(ring.callId, how)
    clock.settle()
  }

  fun mute(muted: Boolean, ring: DoorbellRing = first) {
    calls.mute(ring.callId, muted)
    clock.settle()
  }

  fun word(text: String, carrier: Int = 0) {
    carriers[carrier].emit(CarrierEvent.Text(text))
    clock.settle()
  }

  /** The camera's sound, at its pace. */
  fun hear(carrier: Int = 0, frames: Int = 5) {
    val line = carriers[carrier]
    line.emit(CarrierEvent.Text("""{"t":"opened","stream":1,"audio":true,"talk":true}"""))
    line.emit(CarrierEvent.Bytes(hubBytes(MediaKind.AUDIO_CONFIG, 1, 0, configPayload(), 1)))
    repeat(frames) {
      line.emit(CarrierEvent.Bytes(hubBytes(MediaKind.AUDIO_FRAME, 1, clock.now, byteArrayOf(1, 0), 1)))
      clock.advance(32)
    }
    clock.advance(100)
  }

  /** Answered, activated and heard. */
  fun live() {
    ringing()
    answer()
    activate()
    hear()
  }

  fun unmuteAndTalk(carrier: Int = 0) {
    mute(false)
    word("""{"t":"talk.started","stream":1}""", carrier)
    clock.advance(LiveCall.UNMUTE_GUARD_MS)
  }

  fun speak(audio: Int = 0) {
    clock.advance(40)
    audios[audio].events?.invoke(CallAudioEvent.Microphone(ShortArray(320) { 9000 }, 40))
    clock.settle()
  }

  fun count(line: String): Int = log.count { it == line }
  val hangUps: Int get() = asked.count { it.startsWith("hang_up") }
}
