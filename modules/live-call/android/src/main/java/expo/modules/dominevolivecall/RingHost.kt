package expo.modules.dominevolivecall

/**
 * The doorbell calls with native sound on one phone: it joins the ring, the system's call layer, the foreground service
 * and `DoorbellCalls`. It knows no screen: a call lives as long as the service does.
 *
 * Everything public is called on the main thread; `hasMicrophone` may be read on any.
 *
 * `makeCalls` is given what the audio asks before it opens the microphone.
 */
class RingHost(
  private val platform: RingPlatform,
  private val ended: EndedRings,
  makeCalls: (CallSystem, mayOpenMicrophone: () -> Boolean) -> DoorbellCalls,
) {
  private companion object {
    /** The last words kept for a JavaScript side that was not listening. */
    const val STATES_MAX = 16
    const val RING_CALL = "onRingCall"
    const val TALK_REFUSED = "onRingTalkRefused"
  }

  private class Hosted(val ring: HostRing, val untilMs: Long) {
    var call: SystemCall? = null
    var isRefused = false
    var isAnswered = false
    var isSystemAnswered = false
    var grant: ForegroundGrant? = null
    var isActivated = false
    /** The system's mute closed a microphone the person had opened: its release opens it again. */
    var reopensMicrophone = false
    var route = CallRoute.AUTOMATIC
    var current: Endpoint? = null
    var available = emptyList<Endpoint>()
    var last: DoorbellState? = null
    /** Set once, when the call failed: whether that went to a notification. */
    var isFailureNotified: Boolean? = null
  }

  private val hosted = linkedMapOf<String, Hosted>()
  private val states = linkedMapOf<String, Map<String, Any>>()

  /** The service of the answered call holds the microphone. */
  @Volatile
  var hasMicrophone = false
    private set

  private val system = object : CallSystem {
    override fun end(callId: String, how: SystemCallEnd) = platform.onMain {
      val entry = hosted[callId] ?: return@onMain
      val cause = if (how == SystemCallEnd.FAILED) HostEnd.LOCAL else HostEnd.REMOTE
      finish(entry, RingEnd.CANCELLED, "remote", cause)
    }

    override fun state(state: DoorbellState) = platform.onMain { publish(state) }

    override fun talkRefused(ring: DoorbellRing, reason: TalkRefusal) = platform.onMain {
      platform.emit(TALK_REFUSED, mapOf("callId" to ring.callId, "deviceId" to ring.camera, "reason" to reason.word))
    }
  }

  private val calls = makeCalls(system) { platform.mayRecord && hasMicrophone }

  fun isNative(callId: String): Boolean = callId in hosted

  fun state(callId: String): Map<String, Any>? = states[callId]

  /** `null`: not a ring of this kind, the caller shows it as before. Else whether it is shown. */
  fun ring(ring: HostRing): Boolean? {
    if (ring.callId in hosted) return true
    if (!platform.canCarry || !platform.isChosen) return null
    if (ended.isEnded(ring.callId)) return false
    val entry = Hosted(ring, ended.after(ring.ringMs))
    hosted[ring.callId] = entry
    var isShown = false
    // Without a registration that may ask for the pass, it is handed in by `handPass`.
    calls.ring(DoorbellRing(ring.callId, ring.camera, ring.hubKey)) { isShown = platform.showRinging(ring) }
    if (!isShown) {
      hosted.remove(ring.callId)
      calls.end(ring.callId, RingEnd.UNANSWERED)
      return false
    }
    entry.call = platform.addToSystem(ring, events(entry))
    platform.after(ring.ringMs) {
      if (!entry.isAnswered) finish(entry, RingEnd.UNANSWERED, "timeout", HostEnd.MISSED)
    }
    return true
  }

  /**
   * The hub withdrew the ring. A call this phone answered stays: a cancel ends a ring. `false`: no such ring here.
   */
  fun cancel(callId: String, isAnsweredElsewhere: Boolean): Boolean {
    val entry = hosted[callId] ?: return false
    if (!entry.isAnswered) {
      val how = if (isAnsweredElsewhere) RingEnd.ANSWERED_ELSEWHERE else RingEnd.CANCELLED
      finish(entry, how, "remote", HostEnd.REMOTE)
    }
    return true
  }

  /** A screen of the app is up: a call that only listens takes the microphone, when the person allows it. */
  fun appVisible() {
    if (!platform.mayRecord) return
    for (entry in hosted.values.filter { it.isAnswered && it.grant == ForegroundGrant.LISTEN_ONLY }) {
      platform.startForeground(entry.ring, true) { grant ->
        platform.onMain {
          granted(entry, grant)
          if (hosted[entry.ring.callId] === entry) entry.last?.let(::publish)
        }
      }
    }
  }

  /**
   * `false`: no such ring. `fromScreen`: from the notification, the ring screen or the app. An answer from the system
   * (a headset, a watch) with no screen of the app gets no microphone from Android: the call listens until `appVisible`.
   */
  fun answer(callId: String, fromScreen: Boolean = false): Boolean {
    val entry = hosted[callId] ?: return false
    if (entry.isAnswered) return true
    // One call at a time: the one that was on ends before this one takes the phone.
    for (other in hosted.values.filter { it.isAnswered }) finish(other, RingEnd.HUNG_UP, "hangup", HostEnd.LOCAL)
    entry.isAnswered = true
    platform.stopRinging(entry.ring)
    calls.answer(callId) {}
    if (entry.isRefused) {
      calls.fail(callId, LiveCallEnd.AudioUnavailable)
      return true
    }
    val withMicrophone = platform.mayRecord && (fromScreen || platform.isAppVisible)
    platform.startForeground(entry.ring, withMicrophone) { grant -> platform.onMain { granted(entry, grant) } }
    entry.call?.answer { isTaken -> platform.onMain { systemAnswered(entry, isTaken) } }
    return true
  }

  /** Hang up, or decline while it rings: the notification, or the app. */
  fun hangUp(callId: String) {
    val entry = hosted[callId] ?: return
    end(entry, HostEnd.LOCAL)
  }

  /** The person's own choice, in the app. It is the last word over what the system's mute remembered. */
  fun setMuted(callId: String, muted: Boolean) {
    hosted[callId]?.reopensMicrophone = false
    calls.mute(callId, muted)
  }

  fun setRoute(callId: String, route: String) {
    val entry = hosted[callId] ?: return
    val chosen = CallRoute.entries.firstOrNull { it.word == route } ?: return
    entry.route = chosen
    calls.setRoute(callId, chosen)
    applyRoute(entry)
  }

  /** `null`: taken, else why not, `camera` among them. `livesMs`: how long the pass is good for. */
  fun handPass(callId: String, address: String, token: String, camera: Int, livesMs: Long): String? {
    val own = hosted[callId]?.ring?.camera
    val refusal = when {
      token.isEmpty() -> "token"
      own != null && own != camera -> "camera"
      else -> calls.handPass(callId, address, Secret(token), camera, livesMs)
    }
    if (refusal != null) platform.warn("ring: a handed pass was refused, $refusal", camera)
    return refusal
  }

  /** The service went away under the call. */
  fun serviceGone() {
    for (entry in hosted.values.filter { it.isAnswered }) end(entry, HostEnd.LOCAL)
  }

  private fun end(entry: Hosted, how: HostEnd) {
    if (entry.isAnswered) finish(entry, RingEnd.HUNG_UP, "hangup", how)
    else finish(entry, RingEnd.DECLINED, "declined", HostEnd.REJECTED)
  }

  private fun events(entry: Hosted) = object : SystemCallEvents {
    private val isOn: Boolean get() = hosted[entry.ring.callId] === entry

    override fun onAnswer() {
      if (isOn) answer(entry.ring.callId)
    }

    override fun onDisconnect() {
      if (isOn) end(entry, HostEnd.LOCAL)
    }

    override fun onInactive() {
      if (isOn && entry.isAnswered) calls.fail(entry.ring.callId, LiveCallEnd.Interrupted)
    }

    /**
     * The system's word is not only the person's (the whole phone's microphone may be muted): muting is always taken,
     * a release opens only what that mute closed. The first unmute of a call is made in the app.
     */
    override fun onMuted(isMuted: Boolean) {
      if (!isOn) return
      if (isMuted) {
        if (entry.last?.status?.isMuted == false) entry.reopensMicrophone = true
        calls.mute(entry.ring.callId, true)
      } else if (entry.reopensMicrophone) {
        entry.reopensMicrophone = false
        calls.mute(entry.ring.callId, false)
      }
    }

    override fun onEndpoints(current: Endpoint?, available: List<Endpoint>) {
      if (!isOn) return
      val isNew = available.toSet() != entry.available.toSet()
      entry.current = current
      entry.available = available
      // A choice made in the system's own screen stays until a way comes or goes.
      if (isNew) applyRoute(entry)
    }

    override fun onFailed() {
      if (!isOn) return
      platform.warn("ring: the system would not have the call", entry.ring.camera)
      entry.isRefused = true
      if (entry.isAnswered) calls.fail(entry.ring.callId, LiveCallEnd.AudioUnavailable)
    }
  }

  private fun granted(entry: Hosted, grant: ForegroundGrant) {
    if (hosted[entry.ring.callId] !== entry) {
      if (hosted.values.none { it.isAnswered }) platform.stopForeground()
      return
    }
    entry.grant = grant
    hasMicrophone = grant == ForegroundGrant.FULL
    when (grant) {
      ForegroundGrant.REFUSED -> {
        platform.warn("ring: the call's service was refused", entry.ring.camera)
        calls.fail(entry.ring.callId, LiveCallEnd.AudioUnavailable)
      }
      ForegroundGrant.LISTEN_ONLY -> {
        platform.warn("ring: the microphone is not allowed, the call listens only", entry.ring.camera)
        entry.last?.let(::publish)
        activate(entry)
      }
      ForegroundGrant.FULL -> activate(entry)
    }
  }

  private fun systemAnswered(entry: Hosted, isTaken: Boolean) {
    if (hosted[entry.ring.callId] !== entry) return
    if (!isTaken) {
      platform.warn("ring: the system did not take the answer", entry.ring.camera)
      return calls.fail(entry.ring.callId, LiveCallEnd.AudioUnavailable)
    }
    entry.isSystemAnswered = true
    applyRoute(entry)
    activate(entry)
  }

  /** The phone's audio is the call's once the system took the answer and the service runs. */
  private fun activate(entry: Hosted) {
    val grant = entry.grant ?: return
    if (entry.isActivated || !entry.isSystemAnswered || grant == ForegroundGrant.REFUSED) return
    entry.isActivated = true
    calls.activated()
  }

  private fun applyRoute(entry: Hosted) {
    if (!entry.isSystemAnswered) return
    endpointFor(entry.route, entry.current, entry.available)?.let { entry.call?.route(it) }
  }

  private fun publish(state: DoorbellState) {
    val callId = state.ring.callId
    val entry = hosted[callId]
    entry?.last = state
    // A call that comes back after a lost link is muted, whatever the system's mute had closed.
    if (state.status.state == LiveCallState.Reconnecting) entry?.reopensMicrophone = false
    val body = ringStatePayload(state, entry?.grant == ForegroundGrant.LISTEN_ONLY)
    val failure = state.failure
    if (failure != null && entry != null) tellFailure(entry, failure)
    states.remove(callId)
    states[callId] = body
    while (states.size > STATES_MAX) states.remove(states.keys.first())
    platform.emit(RING_CALL, body)
  }

  /** Once per call. With the app on screen it is the screen that says it. */
  private fun tellFailure(entry: Hosted, failure: CallFailure) {
    if (entry.isFailureNotified != null) return
    val isNotified = !platform.isAppVisible || platform.isScreenLocked
    entry.isFailureNotified = isNotified
    val told = if (isNotified) "by notification" else "on screen"
    platform.warn("ring: the call failed (${failure.word}), told $told", entry.ring.camera)
    if (isNotified) platform.showFailure(entry.ring, failure)
  }

  private fun finish(entry: Hosted, how: RingEnd, cause: String, told: HostEnd) {
    val callId = entry.ring.callId
    if (hosted[callId] !== entry) return
    hosted.remove(callId)
    calls.end(callId, how)
    platform.stopRinging(entry.ring)
    entry.call?.disconnect(told)
    if (entry.isAnswered && hosted.values.none { it.isAnswered }) {
      hasMicrophone = false
      platform.stopForeground()
    }
    // One that failed on screen stays until the app has read it once: an app the answer started has no page yet.
    if (platform.answeredCall() == callId && entry.isFailureNotified != false) platform.forgetAnswer()
    ended.end(callId, entry.untilMs)
    platform.ended(entry.ring, cause, entry.isAnswered)
  }
}
