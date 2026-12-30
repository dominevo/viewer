package expo.modules.dominevolivecall

/**
 * Decisions of the ring that the Android classes only carry out: no framework is needed for them, so the module's
 * checks run them.
 */

/**
 * The rings of this process that are over, each remembered until it could no longer ring, and who wants to hear of
 * one's end. Main thread.
 */
class EndedRings(private val now: () -> Long) {
  companion object {
    const val MAX = 32
    /** For a ring that says no expiry: the longest a phone rings. */
    const val UNKNOWN_EXPIRY_MS = 60_000L
  }

  private val until = linkedMapOf<String, Long>()
  private val watchers = mutableMapOf<String, () -> Unit>()

  /** The moment `ms` from now, on this memory's clock. */
  fun after(ms: Long): Long = now() + ms

  fun end(callId: String, untilMs: Long? = null) {
    // The first word of its expiry stands: a later one may not know it.
    if (!isEnded(callId)) {
      until.remove(callId)
      until[callId] = untilMs ?: after(UNKNOWN_EXPIRY_MS)
      while (until.size > MAX) until.remove(until.keys.first())
    }
    watchers.remove(callId)?.invoke()
  }

  fun isEnded(callId: String): Boolean = until[callId]?.let { it > now() } == true

  /** `onEnd` runs once, when this call ends. The returned function takes the wish back. */
  fun watch(callId: String, onEnd: () -> Unit): () -> Unit {
    watchers[callId] = onEnd
    return { watchers.remove(callId, onEnd) }
  }
}

enum class RingStep { SHOW, ANSWER, IGNORE }

/**
 * What the ring screen does with a ring it is handed, at its start or while it is up: one ring at a time, the newest.
 * It closes when the call it holds ends.
 */
class RingScreen(private val ended: EndedRings, private val close: () -> Unit) {
  private var held: String? = null
  private var unwatch: (() -> Unit)? = null

  fun take(callId: String, isAnswer: Boolean): RingStep {
    if (ended.isEnded(callId)) {
      if (held == null) close()
      return RingStep.IGNORE
    }
    unwatch?.invoke()
    held = callId
    unwatch = ended.watch(callId, close)
    return if (isAnswer) RingStep.ANSWER else RingStep.SHOW
  }

  fun gone() {
    unwatch?.invoke()
    unwatch = null
  }
}

/** The answer's wait for the foreground service: a service still starting is not stopped. */
class ForegroundStart {
  private var waiting: ((ForegroundGrant) -> Unit)? = null

  fun begin(done: (ForegroundGrant) -> Unit) {
    waiting = done
  }

  fun said(grant: ForegroundGrant) {
    val done = waiting ?: return
    waiting = null
    done(grant)
  }

  /** Android ends an app whose service was stopped before it said what it became. */
  fun unlessStarting(stop: () -> Unit) {
    if (waiting == null) stop()
  }
}

/** Tells a service that went away by itself from one this side stopped. */
class ServiceGeneration {
  private var started = 0
  private var stopped = 0

  fun start(): Int {
    started += 1
    return started
  }

  fun stop() {
    stopped = started
  }

  fun isGone(generation: Int): Boolean = generation > stopped
}

/** The foreground service's types: `phoneCall` from Android 10, `microphone` from 11. The values are the platform's. */
fun serviceTypes(sdk: Int, withMicrophone: Boolean, phoneCall: Int, microphone: Int): Int {
  val types = if (sdk >= 29) phoneCall else 0
  return if (withMicrophone && sdk >= 30) types or microphone else types
}

/** The system is told of an answer once: not when the person answered in its own screen. */
class SystemAnswer {
  var isBySystem = false

  fun answer(done: (Boolean) -> Unit, ask: ((Boolean) -> Unit) -> Unit) {
    if (isBySystem) done(true) else ask(done)
  }
}

/** A cancelled unlock gives up the answer only when the sound is JavaScript's: a native call stays on. */
fun forgetsAnswerOnCancelledUnlock(isNative: Boolean): Boolean = !isNative
