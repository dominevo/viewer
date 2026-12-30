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
    /** The answer of the person is fulfilled or failed within this. */
    const val ANSWER_MAX_MS = 3000L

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
    var isAnswered = false
    var didAsk = false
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
   * A pass the app's JavaScript got for a ring, when this phone could not ask over https. The address is one the app's
   * signed-in connection has verified. `null`: taken. Else why it is not (`HandedAddress`).
   */
  fun handPass(callId: String, address: String, token: Secret, camera: Int): String? {
    HandedAddress.refusal(address)?.let { return it.word }
    queue.soon {
      val call = calls[callId]
      if (call != null && call.ring.camera == camera) prepare(call, CallPass(address, camera, token))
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
    // It ended while it rang, for a word of the hub: there is nothing to answer into.
    val state = live.status.state
    if (state is LiveCallState.Ended) return finish(call, state.end)
    silence(except = callId)
    ask(call, CallLiveVerb.ANSWERED)
    live.answer(fulfilled = false)
    queue.after(ANSWER_MAX_MS) {
      if (call.answer != null) {
        log("call: the answer was not connected in time", call.ring.camera)
        finish(call, LiveCallEnd.Failed)
      }
    }
    follow(call)
  }

  private fun silence(except: String?) {
    for (call in calls.values.toList()) if (call.ring.callId != except && call.isAnswered) call.live?.systemDeactivated()
  }

  private fun ask(call: Call, verb: CallLiveVerb) {
    // No registration of the hub that rang: only a handed pass can serve the call.
    if (call.ring.hubKey == null) return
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
    if (outcome is PassOutcome.Pass) return prepare(call, outcome.pass)
    log("call: no pass, ${outcome.word}", call.ring.camera)
    call.refusal = outcome
    if (!call.isAnswered) return
    if (outcome == PassOutcome.Unknown) finish(call, LiveCallEnd.Cancelled)
    if (outcome == PassOutcome.NoAccess) finish(call, LiveCallEnd.Failed)
  }

  private fun prepare(call: Call, pass: CallPass) {
    call.token?.let { return it.replace(pass.token) }
    val live = call.live ?: return
    val isOver = call.isOver
    val token = PassToken(pass.token)
    call.token = token
    fun way(address: String) = HubRequest.access(pass, send, isOver::get, address, token)
    live.prepare(pass.camera, way(pass.address), pass.other?.let(::way))
    renew(call)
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
    call.live?.end(cause)
    call.answer?.invoke(false)
    call.answer = null
    call.live?.let { publish(call, it.status) }
    if (hangsUp && call.didAsk) ask(call, CallLiveVerb.HANG_UP)
  }

  private fun publish(call: Call, status: LiveCallStatus) {
    val end = (status.state as? LiveCallState.Ended)?.let { word(call, it.end) }
    system.state(DoorbellState(call.ring, status, end))
  }

  private fun word(call: Call, cause: LiveCallEnd): String {
    val refusal = call.refusal
    if (refusal == PassOutcome.Unknown || refusal == PassOutcome.NoAccess) return refusal.word
    return cause.word
  }
}
