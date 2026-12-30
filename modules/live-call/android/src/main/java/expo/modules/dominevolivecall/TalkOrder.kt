package expo.modules.dominevolivecall

import kotlin.math.max
import kotlin.math.min

/** Why a talk did not begin. */
enum class TalkRefusal(val word: String) {
  /** Somebody else talks through this camera. */
  BUSY("busy"),
  /** The camera has no speaker the hub can use. */
  CAMERA("camera"),
  CAMERA_ASLEEP("camera-asleep"),
  NO_RIGHT("no-right"),
  NO_ANSWER("no-answer"),
  FAILED("failed"),
}

enum class TalkEnd(val word: String) {
  HUNG_UP("hung-up"),
  SILENCE("silence"),
  TIME_LIMIT("time-limit"),
  SESSION_LOST("session-lost"),
  NO_RIGHT("no-right"),
  CONNECTION_LOST("connection-lost"),
  FAILED("failed"),
}

sealed interface TalkState {
  data object Asking : TalkState
  data object Talking : TalkState
  data class Refused(val reason: TalkRefusal) : TalkState
  data class Ended(val reason: TalkEnd) : TalkState
}

/**
 * One request for a talk session. Its reply hands it back, so a late one is not taken for a later talk, of this
 * `TalkOrder` or of another one. `number` counts from 1 in each `TalkOrder`.
 */
data class TalkAsk(private val talk: Any, val number: Int)

/** What the owner of a talk must do, in this order. */
sealed interface TalkEffect {
  /** Ask the hub over HTTP for a talk session, and answer with `sessionGranted` or `sessionRefused`. */
  data class AskSession(val ask: TalkAsk) : TalkEffect
  /** The same request once more, with the number of the session. */
  data class RenewSession(val session: Secret, val ask: TalkAsk) : TalkEffect
  data class Start(val session: Secret) : TalkEffect
  data object Stop : TalkEffect
  class Voice(val seq: Long, val timeMs: Long, val payload: ByteArray) : TalkEffect
  data class Told(val state: TalkState) : TalkEffect
}

/**
 * One stream's talk, from the first unmute to its end. It holds no clock and no timer: every call says what time it is,
 * and `nextMs` when to call `tick`. It belongs to one thread.
 */
class TalkOrder {
  private companion object {
    /** The hub gives the camera about so long to wake up and to open its speaker. */
    const val SESSION_MAX_MS = 20_000L
    const val HUB_WORD_MAX_MS = 5000L
    /** From one request to the next: the hub ends a session 30 s after the last one came in. */
    const val RENEW_EVERY_MS = 15_000L
    const val RENEW_AGAIN_MS = 4000L
    const val RENEW_MAX_MS = 8000L
  }

  private enum class Phase { IDLE, SESSION, ASKED, TALKING }

  private var phase = Phase.IDLE
  private var session: Secret? = null
  /** Of the phase it is in. */
  private var phaseMs = 0L
  /** The time of a voice counts from `talk.start`. */
  private var startMs = 0L
  private var requestMs: Long? = null
  private var renewAtMs: Long? = null
  private var seq = 0L
  private var window = VoiceWindow()
  /** Talks this side stopped and the hub has not ended yet: its words belong to them, not to the next one. */
  private var owed = 0
  private val id = Any()
  private var asks = 0
  /** The request that is on its way for the talk that is on. A reply to any other is to a retired one. */
  private var ask: TalkAsk? = null
  /** Requests for a new session that had no reply. A session that one of them still brings has to be given back. */
  private val opening = mutableSetOf<TalkAsk>()

  var isMuted = true
    private set

  val isTalking: Boolean get() = phase == Phase.TALKING

  // ── The person ─────────────────────────────────────────────────────────────

  /** The first unmute opens the talk. A later mute keeps it, and the visitor hears silence. */
  fun setMuted(muted: Boolean, now: Long): List<TalkEffect> {
    isMuted = muted
    if (muted || phase != Phase.IDLE) return emptyList()
    enter(Phase.SESSION, now)
    val ask = request(now)
    opening += ask
    return listOf(TalkEffect.Told(TalkState.Asking), TalkEffect.AskSession(ask))
  }

  fun hangUp(now: Long): List<TalkEffect> =
    if (phase == Phase.IDLE) emptyList() else over(TalkState.Ended(TalkEnd.HUNG_UP), now)

  /** The line is given up as dead: a stop is still sent, in case it arrives, and the talk was lost, not hung up. */
  fun giveUp(now: Long): List<TalkEffect> =
    if (phase == Phase.IDLE) emptyList() else over(TalkState.Ended(TalkEnd.CONNECTION_LOST), now)

  /** The carrier is gone: there is nothing to send on, and the hub ends what it had by itself. */
  fun lost(now: Long): List<TalkEffect> = hubOver(TalkState.Ended(TalkEnd.CONNECTION_LOST), now)

  /** The microphone gives frames for as long as the talk is on, muted too: the hub ends a talk that says nothing. */
  fun voice(frame: VoiceFrame, now: Long, waitingBytes: Long): List<TalkEffect> {
    if (phase != Phase.TALKING) return emptyList()
    if (window.isUnheard(now)) return over(TalkState.Ended(TalkEnd.CONNECTION_LOST), now)
    if (now - frame.spokenAtMs > VoiceRate.LATE_MAX_MS || !window.mayGo(now, waitingBytes)) return emptyList()
    val payload = if (isMuted) ByteArray(frame.payload.size) { MuLaw.SILENCE } else frame.payload
    window.sent(seq, now)
    return listOf(TalkEffect.Voice(seq, max(0, frame.spokenAtMs - startMs), payload)).also { seq += 1 }
  }

  // ── The hub ────────────────────────────────────────────────────────────────

  fun sessionGranted(granted: Secret, reply: TalkAsk, now: Long): List<TalkEffect> {
    val isNewSession = opening.remove(reply)
    if (reply != ask) {
      // Nobody wants it any more. A stream that carries no talk takes it and ends it.
      if (!isNewSession || phase != Phase.IDLE) return emptyList()
      owed += 1
      return listOf(TalkEffect.Start(granted), TalkEffect.Stop)
    }
    val askedMs = requestMs ?: now
    ask = null
    requestMs = null
    return when (phase) {
      Phase.IDLE -> emptyList()
      Phase.SESSION -> {
        session = granted
        startMs = now
        seq = 0
        window = VoiceWindow()
        renewAtMs = askedMs + RENEW_EVERY_MS
        enter(Phase.ASKED, now)
        listOf(TalkEffect.Start(granted))
      }
      Phase.ASKED, Phase.TALKING -> {
        renewAtMs = askedMs + RENEW_EVERY_MS
        emptyList()
      }
    }
  }

  /** `status`: of the HTTP answer, `null` when there was none. `reason`: the word in its body. */
  fun sessionRefused(status: Int?, reason: String?, reply: TalkAsk, now: Long): List<TalkEffect> {
    opening -= reply
    if (reply != ask) return emptyList()
    ask = null
    requestMs = null
    return when (phase) {
      Phase.IDLE -> emptyList()
      Phase.SESSION -> over(TalkState.Refused(refusalOf(status, reason)), now)
      Phase.ASKED, Phase.TALKING -> {
        if (status != null && status in 400..499 && status != 408 && status != 429) {
          val isNoRight = reason != "session-gone" && status in NO_RIGHT
          return over(TalkState.Ended(if (isNoRight) TalkEnd.NO_RIGHT else TalkEnd.SESSION_LOST), now)
        }
        renewAtMs = now + RENEW_AGAIN_MS
        emptyList()
      }
    }
  }

  fun heard(word: TalkWord, now: Long): List<TalkEffect> {
    if (owed > 0) {
      if (word is TalkWord.Refused || word is TalkWord.Ended) owed -= 1
      return emptyList()
    }
    return when (word) {
      is TalkWord.Started -> {
        if (phase != Phase.ASKED) return emptyList()
        enter(Phase.TALKING, now)
        listOf(TalkEffect.Told(TalkState.Talking))
      }
      is TalkWord.Heard -> {
        window.confirmed(word.seq)
        emptyList()
      }
      is TalkWord.Refused -> hubOver(TalkState.Refused(refusalOf(null, word.reason)), now)
      is TalkWord.Ended -> hubOver(TalkState.Ended(endOf(word.reason)), now)
    }
  }

  // ── Time ───────────────────────────────────────────────────────────────────

  val nextMs: Long?
    get() = when (phase) {
      Phase.IDLE -> null
      Phase.SESSION -> phaseMs + SESSION_MAX_MS
      Phase.ASKED -> min(phaseMs + HUB_WORD_MAX_MS, renewMs ?: Long.MAX_VALUE)
      Phase.TALKING -> renewMs
    }

  fun tick(now: Long): List<TalkEffect> {
    val limitMs = when (phase) {
      Phase.IDLE -> return emptyList()
      Phase.SESSION -> SESSION_MAX_MS
      Phase.ASKED -> HUB_WORD_MAX_MS
      Phase.TALKING -> Long.MAX_VALUE
    }
    if (now - phaseMs >= limitMs) return over(TalkState.Refused(TalkRefusal.NO_ANSWER), now)
    val renewMs = renewMs
    val session = session
    if (phase == Phase.SESSION || session == null || renewMs == null || now < renewMs) return emptyList()
    if (requestMs != null) {
      ask = null
      requestMs = null
      renewAtMs = now + RENEW_AGAIN_MS
      return emptyList()
    }
    return listOf(TalkEffect.RenewSession(session, request(now)))
  }

  private fun request(now: Long): TalkAsk {
    requestMs = now
    return TalkAsk(id, ++asks).also { ask = it }
  }

  /** When the next request goes, or when the one on its way counts as lost. */
  private val renewMs: Long? get() = requestMs?.let { it + RENEW_MAX_MS } ?: renewAtMs

  // ── The end ────────────────────────────────────────────────────────────────

  private fun enter(next: Phase, now: Long) {
    phase = next
    phaseMs = now
  }

  /** This side ends it. */
  private fun over(state: TalkState, now: Long): List<TalkEffect> {
    val isWithHub = phase == Phase.ASKED || phase == Phase.TALKING
    if (isWithHub) owed += 1
    return (if (isWithHub) listOf(TalkEffect.Stop) else emptyList()) + hubOver(state, now)
  }

  private fun hubOver(state: TalkState, now: Long): List<TalkEffect> {
    if (phase == Phase.IDLE) return emptyList()
    enter(Phase.IDLE, now)
    session = null
    ask = null
    requestMs = null
    renewAtMs = null
    isMuted = true
    return listOf(TalkEffect.Told(state))
  }
}

private val NO_RIGHT = setOf(401, 403, 404)

private fun refusalOf(status: Int?, reason: String?): TalkRefusal = when {
  status == 409 || reason == "busy" -> TalkRefusal.BUSY
  reason == "talk-unsupported" -> TalkRefusal.CAMERA
  reason == "battery-asleep" || reason == "battery-unavailable" -> TalkRefusal.CAMERA_ASLEEP
  reason == "not-found" || reason == "scope" || reason == "revoked" -> TalkRefusal.NO_RIGHT
  reason == "session-gone" -> TalkRefusal.FAILED
  status in NO_RIGHT -> TalkRefusal.NO_RIGHT
  status == null && reason == null -> TalkRefusal.NO_ANSWER
  else -> TalkRefusal.FAILED
}

private fun endOf(reason: String): TalkEnd = when (reason) {
  "silence" -> TalkEnd.SILENCE
  "time-limit" -> TalkEnd.TIME_LIMIT
  "session-gone" -> TalkEnd.SESSION_LOST
  "access-changed" -> TalkEnd.NO_RIGHT
  else -> TalkEnd.FAILED
}
