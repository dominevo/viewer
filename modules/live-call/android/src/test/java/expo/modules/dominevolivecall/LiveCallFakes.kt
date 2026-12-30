package expo.modules.dominevolivecall

/** Time that moves only when the test says so. */
internal class FakeClock : CallClock {
  override var now = 1000L
    private set

  private class Waiting(val at: Long, val order: Int, val run: () -> Unit)

  private val waiting = mutableListOf<Waiting>()
  private var order = 0
  private val queued = ArrayDeque<() -> Unit>()

  override fun after(ms: Long, run: () -> Unit) {
    order += 1
    waiting.add(Waiting(now + ms, order, run))
  }

  override fun soon(run: () -> Unit) {
    queued.add(run)
  }

  /** What was put behind the present work runs now. */
  fun settle() {
    while (queued.isNotEmpty()) queued.removeFirst()()
  }

  fun advance(ms: Long) {
    val end = now + ms
    var runs = 0
    settle()
    while (true) {
      val next = waiting.filter { it.at <= end }.minWithOrNull(compareBy({ it.at }, { it.order })) ?: break
      waiting.remove(next)
      now = maxOf(now, next.at)
      next.run()
      settle()
      runs += 1
      check(runs < 100_000) { "a timer that does not move on" }
    }
    now = end
  }

  /** The phone slept: the time passed and no timer ran. */
  fun jump(ms: Long) {
    now += ms
  }
}

private fun typeOf(text: String): String = (Json.parse(text)?.value as Map<*, *>)["t"] as String

internal class FakeCarrier(private val log: MutableList<String>) : Carrier {
  private var events: ((CarrierEvent) -> Unit)? = null
  override var waitingBytes = 0L
  var isClosed = false
  var pongs = false
  val voices = mutableListOf<ByteArray>()
  val opened = mutableListOf<Int>()

  override fun open(events: (CarrierEvent) -> Unit) {
    this.events = events
  }

  fun emit(event: CarrierEvent) {
    events?.invoke(event)
  }

  fun says(text: String) = emit(CarrierEvent.Text(text))

  /** The link breaks. */
  fun drop() {
    isClosed = true
    emit(CarrierEvent.Ended(CarrierEnd.Failed))
  }

  override fun send(message: PageMessage) {
    log.add("send ${typeOf(message.text)}")
    if (message is PageMessage.Open) opened.add(message.stream)
    if (pongs && message is PageMessage.Ping) says("""{"t":"pong","id":${message.id}}""")
  }

  override fun send(message: ByteArray) {
    val read = (MediaWire.read(message) as? Reading.Taken)?.value ?: return
    voices.add(read.payload)
    says("""{"t":"talk.ack","stream":1,"seq":${read.header.seq}}""")
  }

  override fun close(code: Int) {
    isClosed = true
    log.add("close $code")
    emit(CarrierEvent.Ended(CarrierEnd.Closed(code)))
  }
}

internal class FakeAudio(private val log: MutableList<String>) : CallAudio {
  var events: ((CallAudioEvent) -> Unit)? = null
    private set
  var isStartable = true
  var microphone = MicrophoneStart.OPEN
  var starts = 0
    private set
  var attempts = 0
    private set
  var opens = 0
    private set
  /** Runs before the answer to an open, as the real audio says `changed` for an input that no longer fits. */
  var beforeOpened: (() -> Unit)? = null
  var stops = 0
    private set
  var hasTap = false
    private set
  val played = mutableListOf<ByteArray>()
  var isPlayable = true
  val rates = mutableListOf<Int>()

  override fun start(events: (CallAudioEvent) -> Unit): Boolean {
    attempts += 1
    if (!isStartable) return false
    this.events = events
    starts += 1
    log.add("audio start")
    return true
  }

  override fun stop() {
    stops += 1
    hasTap = false
    events = null
    log.add("audio stop")
  }

  override fun sound(config: SoundConfig) {
    rates.add(config.sampleRate)
  }

  override fun play(frame: ByteArray): Boolean {
    if (!isPlayable) return false
    played.add(frame)
    log.add("play ${frame.firstOrNull() ?: 0}")
    return true
  }

  override fun openMicrophone(opened: (MicrophoneStart) -> Unit) {
    opens += 1
    beforeOpened?.invoke()
    if (microphone == MicrophoneStart.OPEN) {
      hasTap = true
      log.add("mic open")
    }
    opened(microphone)
  }

  override fun closeMicrophone() {
    if (hasTap) log.add("mic close")
    hasTap = false
  }

  override fun setRoute(route: CallRoute) {
    log.add("route ${route.word}")
  }
}

/** The hub as the call reaches it: the carriers it was given, and the answers it still waits for. */
internal class FakeHub(private val log: MutableList<String>, private val address: String, private val clock: FakeClock) {
  val carriers = mutableListOf<FakeCarrier>()
  val kinds = mutableListOf<String>()
  var dials = 0
    private set
  var isRefusing = false
  /** The ticket is on its way until the test hands it over. */
  var isTicketHeld = false
  var heldTicket: ((Secret?) -> Unit)? = null
    private set
  private val talk = ArrayDeque<(TalkReply) -> Unit>()

  val access: HubAccess
    get() = HubAccess(
      address,
      ticket = { answered ->
        dials += 1
        if (isTicketHeld) heldTicket = answered else answered(if (isRefusing) null else Secret("s3cr3t-ticket"))
      },
      channel = { _, answered -> answered(Secret("s3cr3t-answer")) },
      talkSession = { _, renew, answered ->
        log.add(if (renew == null) "ask talk" else "renew talk")
        talk.add(answered)
      },
    )

  val makers: CarrierMakers
    get() = CarrierMakers(
      socket = { _, _ -> make("socket") },
      channel = {
        dials += 1
        make("channel")
      },
    )

  private fun make(kind: String): Carrier {
    kinds.add(kind)
    return FakeCarrier(log).also(carriers::add)
  }

  fun answerTalk(reply: TalkReply) {
    check(talk.isNotEmpty()) { "nobody asked" }
    talk.removeFirst()(reply)
    clock.settle()
  }
}

internal fun configPayload(rate: Int = 32_000): ByteArray {
  val codec = "mp4a.40.2".toByteArray()
  val head = byteArrayOf(1, 1, codec.size.toByte(), 2, 0, 0, (rate shr 8).toByte(), rate.toByte())
  return head + codec + byteArrayOf(0x12, 0x88.toByte())
}

internal fun hubBytes(kind: MediaKind, epoch: Int, timeMs: Long, payload: ByteArray, stream: Int): ByteArray {
  val code = if (kind == MediaKind.AUDIO_CONFIG) 3 else 4
  val head = byteArrayOf(code.toByte(), 0, 0, LiveProtocol.HEADER_BYTES.toByte(), 0, 0, 0, 0)
  val time = byteArrayOf((timeMs shr 24).toByte(), (timeMs shr 16).toByte(), (timeMs shr 8).toByte(), timeMs.toByte())
  // No presentation offset, then epoch, run and stream.
  return head + time + byteArrayOf(0, 0, 0, epoch.toByte(), 0, 1, 0, stream.toByte()) + payload
}

/** A call and everything around it. */
internal class Phone(address: String = "https://hub.test") {
  val log = mutableListOf<String>()
  val clock = FakeClock()
  val audio = FakeAudio(log)
  val hub = FakeHub(log, address, clock)
  val news = mutableListOf<LiveCallNews>()
  private var lastState: LiveCallState? = null
  val call: LiveCall = LiveCall(clock, audio, hub.makers, ::heard)
  private var soundMs = 0L

  private fun heard(item: LiveCallNews) {
    news.add(item)
    val state = (item as? LiveCallNews.Status)?.status?.state ?: return
    if (state != lastState && state is LiveCallState.Ended) log.add("state ended")
    lastState = state
  }

  val state: LiveCallState get() = call.status.state
  val carrier: FakeCarrier get() = hub.carriers.last()
  val voices: List<ByteArray> get() = hub.carriers.flatMap { it.voices }
  val opened: List<Int> get() = carrier.opened
  val refusals: List<TalkRefusal> get() = news.filterIsInstance<LiveCallNews.TalkRefused>().map { it.reason }
  val statuses: List<LiveCallStatus> get() = news.filterIsInstance<LiveCallNews.Status>().map { it.status }
  val states: List<LiveCallState>
    get() = statuses.map { it.state }.fold(emptyList()) { all, next -> if (all.lastOrNull() != next) all + next else all }

  fun count(line: String): Int = log.count { it == line }

  fun ring() {
    call.prepare(42, hub.access)
    clock.settle()
    greet()
  }

  fun greet() {
    clock.settle()
    carrier.emit(CarrierEvent.Opened)
    hubSays("""{"t":"welcome","limits":{"streams":4},"features":["sound","talk","sound-only"]}""")
  }

  fun hubSays(text: String) {
    carrier.says(text)
    clock.settle()
  }

  fun hubOpens(canTalk: Boolean = true) = hubSays("""{"t":"opened","stream":1,"audio":true,"talk":$canTalk}""")

  fun answerAndHear() {
    ring()
    call.answer()
    call.systemActivated()
    hubOpens()
    config()
    sound(4)
  }

  fun config(rate: Int = 32_000, epoch: Int = 1, stream: Int = 1) {
    carrier.emit(CarrierEvent.Bytes(hubBytes(MediaKind.AUDIO_CONFIG, epoch, 0, configPayload(rate), stream)))
  }

  /** Frames that arrive and whose moment has not come. */
  fun send(frames: Int, epoch: Int = 1, stream: Int = 1) {
    repeat(frames) {
      // The clock of the camera goes as the phone's does.
      soundMs = maxOf(soundMs + 1, clock.now)
      val payload = byteArrayOf(epoch.toByte(), 0)
      carrier.emit(CarrierEvent.Bytes(hubBytes(MediaKind.AUDIO_FRAME, epoch, soundMs, payload, stream)))
    }
  }

  /** Frames at the pace of the camera, and then the time the buffer holds them. */
  fun sound(frames: Int, epoch: Int = 1, stream: Int = 1) {
    repeat(frames) {
      send(1, epoch, stream)
      clock.advance(32)
    }
    clock.advance(100)
  }

  /** Unmute, and the hub gives the talk. */
  fun talk() {
    call.setMuted(false)
    clock.settle()
    hub.answerTalk(TalkReply.Granted(Secret("s3cr3t-session")))
    hubSays("""{"t":"talk.started","stream":1}""")
    // Past the little that is still cut after an unmute.
    clock.advance(LiveCall.UNMUTE_GUARD_MS)
  }

  /** 40 ms from the microphone, just spoken. */
  fun speak() {
    clock.advance(40)
    hear(40, 0)
  }

  /** A piece of the microphone that was spoken until `endedAgoMs` ago, and arrives now. */
  fun hear(ms: Int, endedAgoMs: Long, level: Short = 9000) {
    audio.events?.invoke(CallAudioEvent.Microphone(ShortArray(ms * 8) { level }, ms + endedAgoMs))
    clock.settle()
  }

  companion object {
    fun live(): Phone = Phone().also {
      it.answerAndHear()
      expect("a live call", LiveCallState.Live, it.state)
    }
  }
}
