package expo.modules.dominevolivecall

/** A ring as the phone shows it. `ringMs`: how long it may still ring. */
data class HostRing(
  val callId: String, val camera: Int, val name: String?, val ringMs: Long,
  /** The registration of this phone that may ask for the ring's pass. */
  val hubKey: String? = null,
)

/** How the system's call layer is told that a call is over. */
enum class HostEnd { LOCAL, REMOTE, REJECTED, MISSED }

/** Where a call's sound can go. */
enum class Endpoint { EARPIECE, SPEAKER, WIRED, BLUETOOTH }

/** What the foreground service was allowed to be. */
enum class ForegroundGrant { FULL, LISTEN_ONLY, REFUSED }

/** One call of the system's call layer. */
interface SystemCall {
  /** `done(false)`: the system did not take the answer. */
  fun answer(done: (Boolean) -> Unit)
  fun disconnect(how: HostEnd)
  fun route(endpoint: Endpoint)
}

/** What the system's call layer says about one call, on the main thread. */
interface SystemCallEvents {
  fun onAnswer()
  fun onDisconnect()
  /** Another call took the phone. */
  fun onInactive()
  fun onMuted(isMuted: Boolean)
  fun onEndpoints(current: Endpoint?, available: List<Endpoint>)
  /** The system would not have this call, or lost it. */
  fun onFailed()
}

/** The phone, as far as `RingHost` needs it. Everything is called on the main thread unless said. */
interface RingPlatform {
  /** The system's call layer is there on this Android. */
  val canCarry: Boolean
  /** The phone's live protocol is the hub's. */
  val isChosen: Boolean
  /** From any thread. */
  fun onMain(run: () -> Unit)
  fun after(ms: Long, run: () -> Unit)
  /** A screen of the app is up: the system lets the microphone be taken. */
  val isAppVisible: Boolean
  /** The phone is locked: a screen of the app under the lock is not seen. */
  val isScreenLocked: Boolean
  /** The person has allowed the microphone. From any thread. */
  val mayRecord: Boolean
  /** The answered ring still kept for JavaScript, if any. */
  fun answeredCall(): String?
  fun forgetAnswer()
  /** `false`: nothing was shown. */
  fun showRinging(ring: HostRing): Boolean
  fun stopRinging(ring: HostRing)
  fun addToSystem(ring: HostRing, events: SystemCallEvents): SystemCall
  fun startForeground(ring: HostRing, withMicrophone: Boolean, done: (ForegroundGrant) -> Unit)
  fun stopForeground()
  /** One ordinary notification that the answered call failed; the platform says nothing when it may not. */
  fun showFailure(ring: HostRing, failure: CallFailure)
  /** The ring is over, for JavaScript. */
  fun ended(ring: HostRing, cause: String, wasAnswered: Boolean)
  fun emit(event: String, body: Map<String, Any>)
  fun warn(line: String, camera: Int)
}

/**
 * Starts the foreground service with the microphone when it may, else without it. Android refuses either with an
 * exception: a `SecurityException`, or (Android 12+) an `IllegalStateException` for a start that is not allowed.
 */
fun startTyped(mayRecord: Boolean, start: (withMicrophone: Boolean) -> Unit): ForegroundGrant {
  fun attempt(withMicrophone: Boolean): Boolean = try {
    start(withMicrophone)
    true
  } catch (_: SecurityException) {
    false
  } catch (_: IllegalStateException) {
    false
  }
  if (mayRecord && attempt(true)) return ForegroundGrant.FULL
  return if (attempt(false)) ForegroundGrant.LISTEN_ONLY else ForegroundGrant.REFUSED
}

/** A connected headset, else the speaker; or the speaker by the person's choice. `null`: nothing to ask for. */
internal fun endpointFor(route: CallRoute, current: Endpoint?, available: List<Endpoint>): Endpoint? {
  val headset = listOf(Endpoint.BLUETOOTH, Endpoint.WIRED).firstOrNull { it in available }
  val wanted = if (route == CallRoute.AUTOMATIC && headset != null) headset else Endpoint.SPEAKER
  return wanted.takeIf { it in available && it != current }
}

/** The setting the next ring reads, as the app's JavaScript mirrors it. */
class LiveProtocolChoice(private val read: () -> String?, private val write: (String) -> Unit) {
  val isHub: Boolean get() = read() == "hub"

  fun set(word: String): Boolean {
    if (word != "hub" && word != "webrtc") return false
    write(word)
    return true
  }
}

/** `onRingCall`, with the same names and words as on the iPhone. `microphoneSilenced` is Android's own. */
internal fun ringStatePayload(state: DoorbellState, isListenOnly: Boolean): Map<String, Any> = buildMap {
  val status = state.status
  put("callId", state.ring.callId)
  put("deviceId", state.ring.camera)
  put("state", status.state.word)
  put("muted", status.isMuted)
  put("route", status.route.word)
  put("microphoneDenied", status.isMicrophoneDenied || isListenOnly)
  put("sound", status.sound.word)
  put("needsPass", state.needsPass)
  put("tellsHub", state.tellsHub)
  state.end?.let { put("end", it) }
  state.failure?.let { put("failure", it.word) }
  if (status.isMicrophoneSilenced) put("microphoneSilenced", true)
}
