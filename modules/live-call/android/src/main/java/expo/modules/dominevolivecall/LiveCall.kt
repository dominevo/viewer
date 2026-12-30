package expo.modules.dominevolivecall

import kotlin.math.max
import kotlin.math.min

/**
 * One answered doorbell call, from the ring to its end: the one owner that joins a `CallLine`, its carrier, the audio
 * and the time. Everything is called on the call's one thread. It has no destructor to lean on: whoever made it ends
 * it with `end`.
 *
 * Nothing is played and nothing of the microphone is touched before both the answer and the system's activation of the
 * call's audio. It holds no login and writes no log.
 */
class LiveCall(
  private val clock: CallClock,
  private val audio: CallAudio,
  private val makers: CarrierMakers,
  private val news: (LiveCallNews) -> Unit,
) {
  internal companion object {
    const val ACTIVATION_MAX_MS = 2000L
    /** The line to the camera is open within this after the answer holds, whatever there is to hear. */
    const val OPEN_MAX_MS = 3000L
    /** A camera that says it is waking up has this long, as talk gives it. */
    const val WAKING_MAX_MS = 20_000L
    const val RECONNECT_MAX_MS = 10_000L
    const val REDIAL_EVERY_MS = 1000L
    const val LONGEST_MS = 10 * 60 * 1000L
    /** So long after the last change of route or hardware the engine is built again. */
    const val SETTLE_MS = 300L
    /** A frame is handed to the player so much before its moment, so that the player does not run dry between two. */
    const val LEAD_MS = 40L
    /** A rebuild that fails is tried again for so long, every `SETTLE_MS`. */
    const val REBUILD_MAX_MS = 3000L
    /** The system took the audio and gave nothing back for so long: the call is over. */
    const val INTERRUPTED_MAX_MS = 60_000L
    /**
     * The converter of the microphone holds a few samples back, so a sample is a little older than it is counted: so
     * much after an unmute is still cut.
     */
    const val UNMUTE_GUARD_MS = 20L
    /** Nothing happened for so long with sound waiting: the phone slept, and what waited is old. */
    const val JUMP_MS = 1000L
  }

  private class Deadline(val atMs: Long, val end: LiveCallEnd)

  /** The ways to the hub, the one in use first. */
  private var hubs: List<HubAccess> = emptyList()
  private val hub: HubAccess? get() = hubs.firstOrNull()
  private var camera = 0
  private var line: CallLine? = null
  private var carrier: Carrier? = null
  /** Of the line and carrier that are on. What comes for an earlier one is nobody's. */
  private var generation = 0
  private var isGreeted = false
  /** Dials in a row that did not get to the hub's greeting, and since when the first of them runs. */
  private var failedWays = 0
  private var downSinceMs: Long? = null
  private var canTalk: Boolean? = null
  private val buffer = JitterBuffer()
  private val framer = VoiceFramer()

  private var end: LiveCallEnd? = null
  private var answeredMs: Long? = null
  /** When the system was told that the answer holds: it activates the audio only after that. */
  private var fulfilledMs: Long? = null
  private var isActivated = false
  private var wasActivated = false
  private var isAudioOn = false
  /** The line to the camera was open once. */
  private var wasLive = false
  private var sound = CameraSound.PENDING
  private var lostMs: Long? = null
  private var isReconnecting = false
  private var isDialDue = false
  private var dialledMs = 0L
  private var redialAtMs: Long? = null
  private var rebuildAtMs: Long? = null
  /** When the engine began to be built again, until it runs. `null` for the first start, which may not fail. */
  private var rebuildSinceMs: Long? = null
  private var deactivatedMs: Long? = null

  private var isMuted = true
  /** Unmuted at least once on this line: the microphone is there whenever the audio is. */
  private var usesMicrophone = false
  private var isMicrophoneOpen = false
  private var isMicrophoneDenied = false
  private var isMicrophoneSilenced = false
  private var unmutedMs = 0L
  /** The first open that failed with a rebuild pending, until one succeeds. */
  private var microphoneFailedMs: Long? = null
  /** An unmute was not taken: the status is said again, also unchanged, so that a mute button outside follows. */
  private var isStatusOwed = false
  private var route = CallRoute.AUTOMATIC

  private var lastMs = clock.now
  private var alarmAtMs: Long? = null
  private var alarm = 0
  private var said = LiveCallStatus(LiveCallState.Preparing)
  /** Told after the work, so that who listens finds the call in order. */
  private val refusals = ArrayDeque<TalkRefusal>()

  val status: LiveCallStatus
    get() = LiveCallStatus(
      state, isMuted, route, isMicrophoneDenied, isGreeted, sound, isMicrophoneSilenced, isHubOutOfReach,
    )

  private val isHubOutOfReach: Boolean
    get() = hubs.isNotEmpty() && (failedWays >= hubs.size || downSinceMs?.let { clock.now - it >= OPEN_MAX_MS } == true)

  private val state: LiveCallState
    get() {
      end?.let { return LiveCallState.Ended(it) }
      return when {
        isReconnecting -> LiveCallState.Reconnecting
        wasLive -> LiveCallState.Live
        answeredMs != null -> LiveCallState.Connecting
        isGreeted -> LiveCallState.Ringing
        else -> LiveCallState.Preparing
      }
    }

  // ── Inputs ─────────────────────────────────────────────────────────────────

  /**
   * While it rings: the way to the hub is opened, and no sound is asked for. `other`: a second way, taken when a line
   * is lost before the hub greets it.
   */
  fun prepare(camera: Int, hub: HubAccess, other: HubAccess? = null) = enter {
    if (hubs.isEmpty()) {
      this.camera = camera
      hubs = listOfNotNull(hub, other)
      dial()
    }
  }

  /** Other ways to the same hub, from a new pass. A line that got to the hub stays; else one is dialled at once. */
  fun reroute(hub: HubAccess, other: HubAccess? = null) = enter {
    if (hubs.isNotEmpty()) {
      hubs = listOfNotNull(hub, other)
      failedWays = 0
      downSinceMs = null
      if (!isGreeted) {
        carrier?.close(LiveProtocol.CLOSE_NORMAL)
        carrier = null
        line = null
        dial()
      }
    }
  }

  /**
   * `fulfilled = false`: the system is told later, with `answerFulfilled`, and only then is its activation and the
   * first sound waited for.
   */
  fun answer(fulfilled: Boolean = true) = enter {
    if (answeredMs == null) {
      answeredMs = clock.now
      if (fulfilled) fulfilledMs = clock.now
      if (isDialDue) dial()
      onLine { line, _ -> line.answer() }
      startAudio()
    }
  }

  fun answerFulfilled() = enter {
    if (answeredMs != null && fulfilledMs == null) fulfilledMs = clock.now
  }

  /** The system activated the audio of the call. */
  fun systemActivated() = enter {
    isActivated = true
    wasActivated = true
    deactivatedMs = null
    startAudio()
  }

  /** The system took the audio, for an interruption or at the end. The line to the hub stays. */
  fun systemDeactivated() = enter {
    isActivated = false
    if (wasActivated) deactivatedMs = deactivatedMs ?: clock.now
    stopAudio()
  }

  /** An unmute that is not taken is answered with a status that says muted. */
  fun setMuted(muted: Boolean) = enter {
    when {
      // While the link is lost the microphone stays closed.
      lostMs != null -> isStatusOwed = !muted
      muted -> {
        mute()
        isStatusOwed = false
      }
      canTalk == false -> refused(TalkRefusal.NO_RIGHT)
      else -> {
        if (isMuted) {
          unmutedMs = clock.now
          framer.clear()
        }
        isMuted = false
        usesMicrophone = true
        microphoneFailedMs = null
        openMicrophone()
      }
    }
  }

  fun setRoute(route: CallRoute) = enter {
    this.route = route
    audio.setRoute(route)
  }

  fun end(cause: LiveCallEnd) = enter { finish(cause) }

  // ── One entry ──────────────────────────────────────────────────────────────

  /**
   * Every input and every event of the outside goes through here. What was due is done first, so that nothing late is
   * taken for on time.
   */
  private fun enter(body: () -> Unit) {
    if (end != null) return
    val now = clock.now
    if (now - lastMs > JUMP_MS) {
      buffer.clear()
      framer.clear()
    }
    lastMs = now
    pass()
    if (end == null) body()
    if (end == null) pass()
    if (end == null) setAlarm()
    publish()
  }

  private fun publish() {
    val status = status
    if (status != said || isStatusOwed) {
      isStatusOwed = false
      said = status
      news(LiveCallNews.Status(status))
    }
    while (refusals.isNotEmpty()) news(LiveCallNews.TalkRefused(refusals.removeFirst()))
  }

  private val deadlines: List<Deadline>
    get() = buildList {
      answeredMs?.let { add(Deadline(it + LONGEST_MS, LiveCallEnd.TooLong)) }
      fulfilledMs?.let {
        if (!wasActivated) add(Deadline(it + ACTIVATION_MAX_MS, LiveCallEnd.AudioUnavailable))
        val openMax = if (sound == CameraSound.WAKING) WAKING_MAX_MS else OPEN_MAX_MS
        if (!wasLive) add(Deadline(it + openMax, LiveCallEnd.Failed))
      }
      val lost = lostMs
      if (lost != null && wasLive) {
        val max = if (sound == CameraSound.WAKING) WAKING_MAX_MS else RECONNECT_MAX_MS
        add(Deadline(lost + max, LiveCallEnd.ConnectionLost))
      }
      deactivatedMs?.let { add(Deadline(it + INTERRUPTED_MAX_MS, LiveCallEnd.Interrupted)) }
    }

  private fun pass() {
    val now = clock.now
    // In the order of the list: of two that passed together the first is told.
    deadlines.firstOrNull { it.atMs <= now }?.let { return finish(it.end) }
    rebuildAtMs?.takeIf { it <= now }?.let {
      rebuildAtMs = null
      val since = rebuildSinceMs ?: now
      stopAudio()
      rebuildSinceMs = since
      startAudio()
    }
    redialAtMs?.takeIf { it <= now }?.let { dial() }
    line?.nextMs?.takeIf { it <= now }?.let { onLine { line, at -> line.tick(at) } }
    play()
  }

  private fun setAlarm() {
    val moments = deadlines.map { it.atMs } +
      listOfNotNull(
        rebuildAtMs, redialAtMs, line?.nextMs, buffer.nextAtMs?.let { it - LEAD_MS },
        downSinceMs?.let { it + OPEN_MAX_MS }?.takeIf { it > clock.now },
      )
    val next = moments.minOrNull() ?: return
    val set = alarmAtMs
    if (set != null && next >= set) return
    alarmAtMs = next
    alarm += 1
    val mine = alarm
    clock.after(max(1, next - clock.now)) {
      if (alarm == mine) {
        alarmAtMs = null
        enter {}
      }
    }
  }

  // ── The line ───────────────────────────────────────────────────────────────

  private fun dial() {
    val hub = hub ?: return
    if (end != null) return
    isDialDue = false
    redialAtMs = null
    dialledMs = clock.now
    downSinceMs = downSinceMs ?: clock.now
    generation += 1
    val next = CallLine(camera)
    if (answeredMs != null) next.answer()
    line = next
    when (CarrierRoute.of(hub.address)) {
      CarrierRoute.SOCKET -> hub.ticket(reply { ticket -> open(ticket?.let { makers.socket(hub.address, it) }) })
      CarrierRoute.CHANNEL -> open(makers.channel(hub.channel))
      null -> finish(LiveCallEnd.Failed)
    }
  }

  private fun open(made: Carrier?) {
    if (made == null) return linkLost(emptyList())
    carrier = made
    val mine = generation
    made.open { event -> if (generation == mine) enter { heard(event) } }
  }

  /** A function of the outside, on the call's thread, and only for the line that asked. */
  private fun <V> reply(take: (V) -> Unit): (V) -> Unit {
    val mine = generation
    return { value -> clock.soon { if (generation == mine) enter { take(value) } } }
  }

  private fun heard(event: CarrierEvent) = onLine { line, now ->
    when (event) {
      is CarrierEvent.Opened -> line.carrierOpened(now)
      is CarrierEvent.Text -> line.text(event.text, now)
      is CarrierEvent.Bytes -> line.binary(event.bytes)
      is CarrierEvent.Ended -> line.carrierEnded(now)
    }
  }

  private fun onLine(step: (CallLine, Long) -> List<CallEffect>) {
    val current = line ?: return
    act(step(current, clock.now))
  }

  private fun act(effects: List<CallEffect>) {
    for (effect in effects) {
      val reason = ((effect as? CallEffect.Told)?.news as? CallNews.Ended)?.reason ?: continue
      return when (reason) {
        CallEnd.ConnectionLost, CallEnd.NoAnswer -> linkLost(effects)
        CallEnd.HungUp -> finish(LiveCallEnd.HungUp, effects)
        else -> finish(LiveCallEnd.Hub(reason), effects)
      }
    }
    effects.forEach(::apply)
  }

  private fun apply(effect: CallEffect) {
    when (effect) {
      is CallEffect.Send -> carrier?.send(effect.message)
      is CallEffect.SendVoice -> carrier?.send(effect.message)
      is CallEffect.CloseCarrier -> carrier?.close(effect.code)
      is CallEffect.AskTalkSession -> askTalk(null, effect.ask)
      is CallEffect.RenewTalkSession -> askTalk(effect.session, effect.ask)
      is CallEffect.Config -> audio.sound(effect.config)
      is CallEffect.Sound -> {
        sound = CameraSound.ON
        if (isAudioOn) buffer.arrived(effect.frame, clock.now)
      }
      is CallEffect.Told -> take(effect.news)
    }
  }

  private fun take(news: CallNews) {
    if (end != null) return
    when (news) {
      is CallNews.Ready -> {
        isGreeted = true
        failedWays = 0
        downSinceMs = null
      }
      is CallNews.Reopening -> sourceLost()
      is CallNews.State -> if (news.word == "waking") sound = CameraSound.WAKING
      is CallNews.Silent -> sound = CameraSound.SILENT
      is CallNews.Opened -> opened(news)
      is CallNews.Talk -> when (val state = news.state) {
        is TalkState.Refused -> refused(state.reason)
        // A talk that ends while the audio is interrupted ends for want of a voice: the person's choice stays, and
        // the next activation asks again.
        is TalkState.Ended -> if (isAudioOn) isMuted = true
        TalkState.Asking, TalkState.Talking -> Unit
      }
      is CallNews.Ended -> Unit
    }
  }

  /** The line is open: the call is on, and the link is back, also while the audio is interrupted. */
  private fun opened(news: CallNews.Opened) {
    wasLive = true
    lostMs = null
    isReconnecting = false
    sound = if (news.hasSound) CameraSound.ON else CameraSound.SILENT
    canTalk = news.canTalk
    if (!news.canTalk && usesMicrophone) {
      closeMicrophone()
      usesMicrophone = false
      refused(TalkRefusal.NO_RIGHT)
    }
  }

  /**
   * The line stays and its sound is asked for again: the microphone is shut and the person is muted, as after a lost
   * link, and the same time is given for the sound to come back.
   */
  private fun sourceLost() {
    buffer.clear()
    closeMicrophone()
    usesMicrophone = false
    isMuted = true
    canTalk = null
    sound = CameraSound.PENDING
    if (lostMs == null) {
      lostMs = clock.now
      isReconnecting = wasLive
    }
  }

  /** Here and on the line, which may be waiting to ask for the talk. */
  private fun mute() {
    isMuted = true
    onLine { line, now -> line.setMuted(true, now) }
  }

  private fun refused(reason: TalkRefusal) {
    mute()
    isStatusOwed = true
    framer.clear()
    refusals.add(reason)
  }

  private fun askTalk(session: Secret?, ask: TalkAsk) {
    hub?.talkSession?.invoke(
      camera,
      session,
      reply { answer: TalkReply ->
        onLine { line, now ->
          when (answer) {
            is TalkReply.Granted -> line.sessionGranted(answer.session, ask, now)
            is TalkReply.Refused -> line.sessionRefused(answer.status, answer.reason, ask, now)
          }
        }
      },
    )
  }

  /** The line is over and the call is not: what it had to say is said, the microphone is closed, and another is dialled. */
  private fun linkLost(effects: List<CallEffect>) {
    val old = carrier
    generation += 1
    carrier = null
    line = null
    for (effect in effects) farewell(old, effect)
    // This way did not get as far as the hub's greeting: the next dial takes the other.
    if (!isGreeted) {
      failedWays += 1
      if (hubs.size > 1) hubs = hubs.drop(1) + hubs.first()
      // A ringing call dials again only at the answer: the time of a way it has not tried does not run.
      if (answeredMs == null && failedWays < hubs.size) downSinceMs = null
    }
    isGreeted = false
    canTalk = null
    // A camera that is waking keeps its longer wait, from the same start, until a line opens.
    if (sound != CameraSound.WAKING) sound = CameraSound.PENDING
    buffer.clear()
    closeMicrophone()
    usesMicrophone = false
    isMuted = true
    // While it only rings, the answer dials.
    if (answeredMs == null) {
      isDialDue = true
      return
    }
    if (lostMs == null) {
      lostMs = clock.now
      isReconnecting = wasLive
    }
    redialAtMs = max(clock.now, dialledMs + REDIAL_EVERY_MS)
  }

  private fun farewell(carrier: Carrier?, effect: CallEffect) {
    when (effect) {
      is CallEffect.Send -> carrier?.send(effect.message)
      is CallEffect.CloseCarrier -> carrier?.close(effect.code)
      else -> Unit
    }
  }

  // ── The audio ──────────────────────────────────────────────────────────────

  private fun startAudio() {
    if (end != null || answeredMs == null || !isActivated || isAudioOn) return
    buffer.clear()
    val isStarted = audio.start { event -> enter { heard(event) } }
    if (!isStarted) {
      val since = rebuildSinceMs
      if (since == null || clock.now - since >= REBUILD_MAX_MS) return finish(LiveCallEnd.AudioUnavailable)
      rebuildAtMs = clock.now + SETTLE_MS
      return
    }
    rebuildSinceMs = null
    isAudioOn = true
    if (usesMicrophone) openMicrophone()
  }

  private fun stopAudio() {
    rebuildAtMs = null
    rebuildSinceMs = null
    if (!isAudioOn) return
    isAudioOn = false
    isMicrophoneOpen = false
    isMicrophoneSilenced = false
    buffer.clear()
    framer.clear()
    audio.stop()
  }

  private fun heard(event: CallAudioEvent) {
    when (event) {
      is CallAudioEvent.Changed -> rebuildAtMs = clock.now + SETTLE_MS
      is CallAudioEvent.Silenced -> if (usesMicrophone) isMicrophoneSilenced = event.isSilenced
      is CallAudioEvent.Microphone -> send(event)
    }
  }

  private fun send(piece: CallAudioEvent.Microphone) {
    if (!isMicrophoneOpen) return
    val perMs = VoiceRate.SAMPLES_PER_SECOND / 1000
    val spokenMs = clock.now - piece.ageMs
    // What the system silenced is sent as silence, whatever the piece holds.
    val samples = if (isMicrophoneSilenced) ShortArray(piece.samples.size) else piece.samples
    // What was spoken before the unmute is never sent. While muted all of it goes on to the line, which sends silence
    // in its place.
    val early = max(0, unmutedMs + UNMUTE_GUARD_MS - spokenMs) * perMs
    val cut = if (isMuted) 0 else min(samples.size.toLong(), early).toInt()
    for (frame in framer.add(samples.copyOfRange(cut, samples.size), spokenMs + samples.size / perMs)) {
      val waiting = carrier?.waitingBytes ?: 0
      onLine { line, now -> line.voice(frame, now, waiting) }
    }
  }

  private fun openMicrophone() {
    if (!isAudioOn) return
    if (isMicrophoneOpen) return unmuteLine()
    audio.openMicrophone { result -> enter { opened(result) } }
  }

  private fun opened(result: MicrophoneStart) {
    if (!isAudioOn || !usesMicrophone) return
    if (result == MicrophoneStart.OPEN) {
      microphoneFailedMs = null
      isMicrophoneOpen = true
      isMicrophoneDenied = false
      return unmuteLine()
    }
    // The audio said that it no longer fits: the wish is kept for the new engine, for so long.
    if (result == MicrophoneStart.FAILED && rebuildAtMs != null) {
      val since = microphoneFailedMs ?: clock.now
      microphoneFailedMs = since
      if (clock.now - since < REBUILD_MAX_MS) return
    }
    isMicrophoneDenied = result == MicrophoneStart.DENIED
    usesMicrophone = false
    mute()
    isStatusOwed = true
  }

  /** The first one asks the hub for the talk. A muted person asks for nothing. */
  private fun unmuteLine() {
    val muted = isMuted
    onLine { line, now -> line.setMuted(muted, now) }
  }

  private fun closeMicrophone() {
    if (!isAudioOn) return
    isMicrophoneOpen = false
    isMicrophoneSilenced = false
    framer.clear()
    audio.closeMicrophone()
  }

  private fun play() {
    if (!isAudioOn) return
    for (frame in buffer.due(clock.now + LEAD_MS)) audio.play(frame.payload)
  }

  // ── The end ────────────────────────────────────────────────────────────────

  /** Microphone, talk, stream, connection, engine: in this order, and once. The news of the end comes after them. */
  private fun finish(cause: LiveCallEnd, effects: List<CallEffect>? = null) {
    if (end != null) return
    closeMicrophone()
    val last = effects ?: line?.hangUp(clock.now).orEmpty()
    end = cause
    isMuted = true
    line = null
    for (effect in last) farewell(carrier, effect)
    generation += 1
    carrier = null
    stopAudio()
    publish()
  }
}
