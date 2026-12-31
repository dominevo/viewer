package expo.modules.dominevolivecall

import java.util.concurrent.atomic.AtomicBoolean

/**
 * The one native owner of the doorbell calls of an Android phone whose live protocol is the hub's: it joins what the
 * system's call layer says, the pass the hub gives for a ring, and the `LiveCall` of it.
 *
 * What it is told (the public functions) comes on one thread, the system's (the main one). What it does runs on the
 * calls' own thread (`queue`), and what it answers may come on that thread: whoever hears it hops back.
 */
class DoorbellCalls(
  private val queue: CallClock,
  private val isChosen: () -> Boolean,
  private val makeAudio: () -> CallAudio,
  private val carriers: CarrierMakers,
  private val passes: CallLive,
  private val send: HubSend,
  private val system: CallSystem,
  private val log: (line: String, camera: Int) -> Unit,
) {
  internal companion object {
    /** The answer of the person is fulfilled or failed within this of the pass the call uses. */
    const val ANSWER_MAX_MS = 3000L

    /**
     * While the call waits for a pass, the answer has this long instead, from the answer itself. A ring that is not
     * answered waits as long as it rings.
     */
    const val PASS_WAIT_MAX_MS = 8000L

    /**
     * The pass of a call is asked again so often: it lives 10 min after the last ask, and a call may last as long, so
     * one of these may fail.
     */
    const val PASS_RENEW_MS = 4 * 60 * 1000L
  }

  private class Call(val ring: DoorbellRing) {
    var live: LiveCall? = null
    val isOver = AtomicBoolean()
    /** Of the pass the call uses, once it has one. */
    var token: PassToken? = null
    var isOwnPass = false
    var ways = emptySet<String>()
    val need = PassNeed()
    /** The last `needsPass` told. */
    var saidNeed = false
    var passWaitEndsMs = 0L
    var connectEndsMs = 0L
    var isAnswered = false
    var wasLive = false
    var didAsk = false
    /** It got a pass of its own: the credential that tells the hub of the end. */
    var tellsHub = false
    var answer: ((Boolean) -> Unit)? = null
    /** What the hub said instead of a pass. */
    var refusal: PassOutcome? = null
  }

  // Of the system's thread. The protocol of a ring is the one of the moment it rang.
  private val native = mutableSetOf<String>()
  private val others = mutableSetOf<String>()
  /** The calls answered and not over, the last one last: the audio is its. */
  private val answeredIds = mutableListOf<String>()

  // Of the calls' thread.
  private val calls = mutableMapOf<String, Call>()

  // ── What the system's call layer says ──────────────────────────────────────

  /**
   * `report` tells the system of the incoming call. It runs first and at once, whatever follows. `true`: the sound of
   * this call is this owner's.
   */
  fun ring(ring: DoorbellRing, report: () -> Unit): Boolean {
    report()
    if (ring.callId in native) return true
    if (ring.callId in others) return false
    if (!isChosen()) {
      others.add(ring.callId)
      return false
    }
    native.add(ring.callId)
    queue.soon { begin(ring) }
    return true
  }

  fun isNative(callId: String): Boolean = callId in native

  /** `done` is called once: `true` when the answer can be fulfilled, `false` when it has to fail. */
  fun answer(callId: String, done: (Boolean) -> Unit) {
    answeredIds.remove(callId)
    answeredIds.add(callId)
    queue.soon { answered(callId, done) }
  }

  fun end(callId: String, how: RingEnd) {
    answeredIds.remove(callId)
    others.remove(callId)
    if (!native.remove(callId)) return
    queue.soon { calls[callId]?.let { close(it, how.cause, how.hangsUp) } }
  }

  /** The system forgot every call. */
  fun reset() {
    for (callId in native.toList()) end(callId, RingEnd.RESET)
    others.clear()
    answeredIds.clear()
  }

  /** The platform cannot carry the call: it ends here, and the system is told. */
  fun fail(callId: String, cause: LiveCallEnd) {
    answeredIds.remove(callId)
    queue.soon { calls[callId]?.let { finish(it, cause) } }
  }

  /** The mute button, the system's or the app's. */
  fun mute(callId: String, muted: Boolean) {
    queue.soon { calls[callId]?.takeIf { it.isAnswered }?.live?.setMuted(muted) }
  }

  fun setRoute(callId: String, route: CallRoute) {
    queue.soon { calls[callId]?.live?.setRoute(route) }
  }

  /** A doorbell call of this owner is answered and not over. */
  val holdsAudio: Boolean get() = answeredIds.isNotEmpty()

  /** The phone's audio is this call's now. `true`: it is a doorbell call of this owner that it is for. */
  fun activated(): Boolean {
    val callId = answeredIds.lastOrNull() ?: return false
    queue.soon { calls[callId]?.live?.systemActivated() }
    return true
  }

  fun deactivated() {
    queue.soon { silence(except = null) }
  }

  /**
   * A pass the app's JavaScript got for a ring, over its own signed-in connection to `address`. `livesMs`: how long it
   * is good for, held to an hour. It is used only while the call says `needsPass`. `null`: nothing against it, else why
   * it is refused: `expired` or a word of `HandedAddress`.
   */
  fun handPass(callId: String, address: String, token: Secret, camera: Int, livesMs: Long): String? {
    HandedAddress.refusal(address)?.let { return it.word }
    if (livesMs <= 0) return "expired"
    val lives = minOf(livesMs, PassNeed.LIVES_MAX_MS)
    queue.soon {
      val call = calls[callId]
      if (call != null && call.ring.camera == camera && call.need.needs(queue.now)) {
        call.need.handed(queue.now + lives)
        use(call, CallPass(address, camera, token), isOwn = false)
        watchNeed(call)
      }
    }
    return null
  }

  // ── The calls, on their thread ─────────────────────────────────────────────

  private fun begin(ring: DoorbellRing) {
    val call = Call(ring)
    call.live = LiveCall(queue, makeAudio(), carriers) { news -> heard(call, news) }
    calls[ring.callId] = call
    ask(call, CallLiveVerb.GET)
  }

  private fun answered(callId: String, done: (Boolean) -> Unit) {
    val call = calls[callId]
    val live = call?.live
    if (call == null || live == null || call.isAnswered) return done(false)
    call.isAnswered = true
    call.answer = done
    call.passWaitEndsMs = queue.now + PASS_WAIT_MAX_MS
    call.connectEndsMs = queue.now + ANSWER_MAX_MS
    // It ended while it rang, for a word of the hub: there is nothing to answer into.
    val state = live.status.state
    if (state is LiveCallState.Ended) return finish(call, state.end)
    silence(except = callId)
    ask(call, CallLiveVerb.ANSWERED)
    live.answer(fulfilled = false)
    watchAnswer(call)
    follow(call)
  }

  /** Fails an answer that did not connect: while a pass is waited for the longer bound, else the connection's own. */
  private fun watchAnswer(call: Call) {
    if (call.answer == null) return
    val waits = call.token == null || call.need.needs(queue.now) || call.live?.status?.isHubOutOfReach == true
    val left = (if (waits) call.passWaitEndsMs else call.connectEndsMs) - queue.now
    if (left > 0) return queue.after(left) { watchAnswer(call) }
    log(if (waits) "call: no pass in time for the answer" else "call: the answer was not connected in time", call.ring.camera)
    finish(call, LiveCallEnd.Failed)
  }

  private fun silence(except: String?) {
    for (call in calls.values.toList()) if (call.ring.callId != except && call.isAnswered) call.live?.systemDeactivated()
  }

  private fun ask(call: Call, verb: CallLiveVerb) {
    // No registration of the hub that rang: only a handed pass can serve the call.
    if (call.ring.hubKey == null) {
      call.need.ownFailed()
      return tellNeed(call)
    }
    call.didAsk = true
    val camera = call.ring.camera
    passes.ask(verb, call.ring) { status, body, asked ->
      queue.soon {
        if (verb == CallLiveVerb.HANG_UP) {
          log("call: hang-up told, ${status ?: "no answer"}", camera)
        } else if (calls[call.ring.callId] === call) {
          passed(call, PassOutcome.read(status, body, camera, asked))
        }
      }
    }
  }

  private fun passed(call: Call, outcome: PassOutcome) {
    if (outcome is PassOutcome.Pass) {
      call.need.own()
      // Said at once: the system's screen can end the call before the next word of it.
      val isNews = !call.tellsHub
      call.tellsHub = true
      use(call, outcome.pass, isOwn = true)
      val live = call.live
      if (isNews && live != null) publish(call, live.status)
      return
    }
    log("call: no pass, ${outcome.word}", call.ring.camera)
    call.refusal = outcome
    // The hub's own no: no other door serves such a call.
    if (outcome == PassOutcome.Unknown || outcome == PassOutcome.NoAccess) call.need.over() else call.need.ownFailed()
    tellNeed(call)
    if (!call.isAnswered) return
    if (outcome == PassOutcome.Unknown) finish(call, LiveCallEnd.Cancelled)
    if (outcome == PassOutcome.NoAccess) finish(call, LiveCallEnd.Failed)
  }

  private fun use(call: Call, pass: CallPass, isOwn: Boolean) {
    val live = call.live ?: return
    val ways = setOfNotNull(pass.address, pass.other)
    val kept = call.token.takeIf { isOwn && call.isOwnPass && ways == call.ways }
    if (kept != null) {
      // The same ways: only the token changes, and a line that got to the hub keeps its way.
      kept.replace(pass.token)
    } else {
      val isFirst = call.token == null
      val isOver = call.isOver
      val token = PassToken(pass.token)
      call.token = token
      call.isOwnPass = isOwn
      call.ways = ways
      fun way(address: String) = HubRequest.access(pass, send, isOver::get, address, token) {
        queue.soon { if (call.token === token && calls[call.ring.callId] === call) refused(call) }
      }
      if (isFirst) {
        live.prepare(pass.camera, way(pass.address), pass.other?.let(::way))
        renew(call)
      } else {
        live.reroute(way(pass.address), pass.other?.let(::way))
      }
    }
    call.need.reach(live.status.isHubOutOfReach)
    if (call.answer != null) {
      call.connectEndsMs = queue.now + ANSWER_MAX_MS
      watchAnswer(call)
    }
    tellNeed(call)
  }

  /** The hub refused the token in use. A phone with its own pass asks for another itself. */
  private fun refused(call: Call) {
    log("call: the pass was refused", call.ring.camera)
    call.need.refused()
    if (call.isOwnPass) ask(call, CallLiveVerb.GET)
    tellNeed(call)
  }

  private fun tellNeed(call: Call) {
    val live = call.live ?: return
    if (calls[call.ring.callId] === call && call.need.needs(queue.now) != call.saidNeed) publish(call, live.status)
  }

  /** Tells when a handed pass comes near its end. */
  private fun watchNeed(call: Call) {
    val at = call.need.nextMs(queue.now) ?: return
    queue.after(at - queue.now) { tellNeed(call) }
  }

  private fun renew(call: Call) {
    queue.after(PASS_RENEW_MS) {
      if (calls[call.ring.callId] === call) {
        ask(call, CallLiveVerb.GET)
        renew(call)
      }
    }
  }

  private fun heard(call: Call, news: LiveCallNews) {
    if (calls[call.ring.callId] !== call) return
    when (news) {
      is LiveCallNews.TalkRefused -> system.talkRefused(call.ring, news.reason)
      is LiveCallNews.Status -> {
        if (news.status.state == LiveCallState.Live) call.wasLive = true
        call.need.reach(news.status.isHubOutOfReach)
        publish(call, news.status)
        // Behind the work that said it: what follows calls into the same call.
        queue.soon { if (calls[call.ring.callId] === call) follow(call) }
      }
    }
  }

  private fun follow(call: Call) {
    val live = call.live ?: return
    val status = live.status
    val state = status.state
    if (state is LiveCallState.Ended) {
      // While it rings it keeps ringing; the answer finds it over.
      if (!call.isAnswered) return log("call: ${word(call, state.end)} while it rings", call.ring.camera)
      return finish(call, state.end)
    }
    val done = call.answer
    if (done != null && status.isConnected) {
      call.answer = null
      done(true)
      live.answerFulfilled()
    }
  }

  /** This side ends the call, and tells the system. */
  private fun finish(call: Call, cause: LiveCallEnd) {
    if (calls[call.ring.callId] !== call) return
    log("call: ended, ${word(call, cause)}", call.ring.camera)
    close(call, cause, hangsUp = true)
    system.end(call.ring.callId, SystemCallEnd.of(cause))
  }

  /** The first cause wins: the call is no longer on once it is closed. */
  private fun close(call: Call, cause: LiveCallEnd, hangsUp: Boolean) {
    if (!calls.remove(call.ring.callId, call)) return
    call.isOver.set(true)
    call.need.over()
    call.live?.end(cause)
    call.answer?.invoke(false)
    call.answer = null
    call.live?.let { publish(call, it.status) }
    if (hangsUp && call.didAsk) ask(call, CallLiveVerb.HANG_UP)
  }

  private fun publish(call: Call, status: LiveCallStatus) {
    val cause = (status.state as? LiveCallState.Ended)?.end
    val end = cause?.let { word(call, it) }
    // A call that only rang has nothing to tell.
    val failure = cause?.takeIf { call.isAnswered }?.let { CallFailure.of(it, call.wasLive) }
    call.saidNeed = call.need.needs(queue.now)
    system.state(DoorbellState(call.ring, status, end, call.saidNeed, call.tellsHub, failure))
  }

  private fun word(call: Call, cause: LiveCallEnd): String {
    val refusal = call.refusal
    if (refusal == PassOutcome.Unknown || refusal == PassOutcome.NoAccess) return refusal.word
    return cause.word
  }
}
