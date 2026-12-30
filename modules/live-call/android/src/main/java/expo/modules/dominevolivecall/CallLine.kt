package expo.modules.dominevolivecall

import kotlin.math.min

/** Why a call has no line any more. The first cause wins. */
sealed interface CallEnd {
  data object HungUp : CallEnd
  /** The hub cannot send sound without pictures: it needs an update. There is no other way to fall back to. */
  data object HubTooOld : CallEnd
  /** The carrier opened, and the hub said nothing. */
  data object NoAnswer : CallEnd
  data object ConnectionLost : CallEnd
  /** The hub said goodbye, with its word. */
  data class Goodbye(val reason: String) : CallEnd
  /** The hub did not open the sound of the camera. */
  data class Refused(val reason: String) : CallEnd
  /** The sound ended at the hub. */
  data class Ended(val reason: String) : CallEnd
}

sealed interface CallNews {
  /** The hub knows this phone. Nothing was opened yet. */
  data object Ready : CallNews
  data class Opened(val hasSound: Boolean, val canTalk: Boolean) : CallNews
  /** For example `waking`, while a battery camera comes up. */
  data class State(val word: String) : CallNews
  data class Silent(val reason: String) : CallNews
  data class Talk(val state: TalkState) : CallNews
  /** The camera went away and the line stays: the sound is asked for again. No talk and no voice meanwhile. */
  data object Reopening : CallNews
  data class Ended(val reason: CallEnd) : CallNews
}

/** What the owner of a call must do, in this order. */
sealed interface CallEffect {
  data class Send(val message: PageMessage) : CallEffect
  class SendVoice(val message: ByteArray) : CallEffect
  data class CloseCarrier(val code: Int) : CallEffect
  /** Answered with `sessionGranted` or `sessionRefused`, with the `ask` it came with. */
  data class AskTalkSession(val ask: TalkAsk) : CallEffect
  data class RenewTalkSession(val session: Secret, val ask: TalkAsk) : CallEffect
  /** Everything after it is decoded with it. */
  class Config(val config: SoundConfig) : CallEffect
  class Sound(val frame: SoundFrame) : CallEffect
  data class Told(val news: CallNews) : CallEffect
}

/**
 * The whole order of one call on one carrier: the greeting while it rings, the sound from the answer on, the talk from
 * the first unmute on, and the end. Pure, like `TalkOrder`, and of one thread.
 */
class CallLine(private val camera: Int) {
  internal companion object {
    /** A camera that went away is asked for again after so long, at most so many times until sound comes. */
    const val REOPEN_AFTER_MS = 1000L
    const val REOPEN_MAX = 5
    /** The refusals of an `open` that a camera on its way back gives. */
    private val PASSING = setOf("source-unavailable", "producer-failed", "busy", "capacity")
    const val WELCOME_MAX_MS = 10_000L
    const val PING_EVERY_MS = 25_000L
    const val PONG_MAX_MS = 5000L
  }

  private enum class Phase { CONNECTING, GREETING, READY, OPEN, REOPENING, OVER }

  private var phase = Phase.CONNECTING
  private var isAnswered = false
  private var canTalk = false
  private var isUnmuteWaiting = false
  private var talk = TalkOrder()
  private var soundEpoch: Int? = null
  private var greetedMs = 0L
  private var pingAtMs = 0L
  /** Asked, and nothing came since. */
  private var askedAliveMs: Long? = null
  private var pingId = 0
  /** The number of the stream that is on: each `open` takes a new one, as the hub wants it. */
  private var stream = 1
  private var reopens = 0
  private var reopenAtMs = 0L

  /** Messages that were not taken. */
  var skipped = 0
    private set

  // ── The person ─────────────────────────────────────────────────────────────

  /** Before it the hub sends no sound, and nothing is asked of the camera. */
  fun answer(): List<CallEffect> {
    if (isAnswered || phase == Phase.OVER) return emptyList()
    isAnswered = true
    return if (phase == Phase.READY) open() else emptyList()
  }

  fun setMuted(muted: Boolean, now: Long): List<CallEffect> {
    if (phase != Phase.OPEN || !canTalk) {
      isUnmuteWaiting = !muted
      return emptyList()
    }
    return told(talk.setMuted(muted, now))
  }

  fun voice(frame: VoiceFrame, now: Long, waitingBytes: Long): List<CallEffect> =
    if (phase == Phase.OPEN) told(talk.voice(frame, now, waitingBytes)) else emptyList()

  fun hangUp(now: Long): List<CallEffect> = end(CallEnd.HungUp, now)

  // ── The talk session, over HTTP ────────────────────────────────────────────

  fun sessionGranted(session: Secret, ask: TalkAsk, now: Long): List<CallEffect> =
    if (phase == Phase.OVER) emptyList() else told(talk.sessionGranted(session, ask, now))

  fun sessionRefused(status: Int?, reason: String?, ask: TalkAsk, now: Long): List<CallEffect> =
    if (phase == Phase.OVER) emptyList() else told(talk.sessionRefused(status, reason, ask, now))

  // ── The carrier ────────────────────────────────────────────────────────────

  fun carrierOpened(now: Long): List<CallEffect> {
    if (phase != Phase.CONNECTING) return emptyList()
    phase = Phase.GREETING
    greetedMs = now
    return listOf(CallEffect.Send(PageMessage.Hello))
  }

  /**
   * The end of this line, with nothing to send. Whoever wants the call back opens another carrier with a new `CallLine`,
   * which begins muted.
   */
  fun carrierEnded(now: Long): List<CallEffect> {
    if (phase == Phase.OVER) return emptyList()
    phase = Phase.OVER
    return told(talk.lost(now)) + CallEffect.Told(CallNews.Ended(CallEnd.ConnectionLost))
  }

  fun text(text: String, now: Long): List<CallEffect> {
    if (phase == Phase.OVER) return emptyList()
    askedAliveMs = null
    return when (val read = HubMessage.read(text)) {
      is Reading.Taken -> heard(read.value, now)
      is Reading.Refused -> skip()
    }
  }

  fun binary(message: ByteArray): List<CallEffect> {
    if (phase == Phase.OVER) return emptyList()
    askedAliveMs = null
    val read = (MediaWire.read(message) as? Reading.Taken)?.value ?: return skip()
    val header = read.header
    if (phase != Phase.OPEN || header.stream != stream) return skip()
    if (header.kind == MediaKind.AUDIO_CONFIG) {
      val config = (SoundConfig.read(read.payload) as? Reading.Taken)?.value ?: return skip()
      soundEpoch = header.epoch
      return listOf(CallEffect.Config(config))
    }
    if (header.kind != MediaKind.AUDIO_FRAME || soundEpoch != header.epoch) return skip()
    reopens = 0
    return listOf(
      CallEffect.Sound(SoundFrame(header.timeMs, header.run, header.epoch, header.isAfterJump, read.payload)),
    )
  }

  // ── Time ───────────────────────────────────────────────────────────────────

  /** When to call `tick`. */
  val nextMs: Long?
    get() = when (phase) {
      Phase.CONNECTING, Phase.OVER -> null
      Phase.GREETING -> greetedMs + WELCOME_MAX_MS
      Phase.READY, Phase.OPEN ->
        min(askedAliveMs?.let { it + PONG_MAX_MS } ?: pingAtMs, talk.nextMs ?: Long.MAX_VALUE)
      Phase.REOPENING -> min(askedAliveMs?.let { it + PONG_MAX_MS } ?: pingAtMs, reopenAtMs)
    }

  fun tick(now: Long): List<CallEffect> {
    when (phase) {
      Phase.CONNECTING, Phase.OVER -> return emptyList()
      Phase.GREETING -> return if (now >= greetedMs + WELCOME_MAX_MS) end(CallEnd.NoAnswer, now) else emptyList()
      Phase.READY, Phase.OPEN, Phase.REOPENING -> Unit
    }
    val asked = askedAliveMs
    if (asked != null && now >= asked + PONG_MAX_MS) return end(CallEnd.ConnectionLost, now)
    var effects = told(talk.tick(now))
    if (asked == null && now >= pingAtMs) {
      pingId += 1
      pingAtMs = now + PING_EVERY_MS
      askedAliveMs = now
      effects = effects + CallEffect.Send(PageMessage.Ping(pingId))
    }
    if (phase == Phase.REOPENING && now >= reopenAtMs) {
      stream += 1
      effects = effects + open()
    }
    return effects
  }

  // ───────────────────────────────────────────────────────────────────────────

  private fun skip(): List<CallEffect> {
    skipped += 1
    return emptyList()
  }

  private fun heard(message: HubMessage, now: Long): List<CallEffect> = when (message) {
    is HubMessage.Welcome -> welcomed(message.features, now)
    is HubMessage.Bye -> end(CallEnd.Goodbye(message.reason), now)
    is HubMessage.Pong -> emptyList()
    is HubMessage.Opened -> on(message.stream) { opened(message, now) }
    is HubMessage.Refused -> on(message.stream) {
      when {
        message.command != "open" -> emptyList()
        reopens > 0 && message.reason in PASSING -> reopen(CallEnd.Refused(message.reason), now)
        else -> end(CallEnd.Refused(message.reason), now)
      }
    }
    is HubMessage.State -> on(message.stream) { listOf(CallEffect.Told(CallNews.State(message.word))) }
    is HubMessage.Ended -> on(message.stream) {
      if (message.reason == "source-lost" && message.fallback == false && phase == Phase.OPEN) {
        reopen(CallEnd.Ended(message.reason), now)
      } else {
        end(CallEnd.Ended(message.reason), now)
      }
    }
    is HubMessage.Audio -> on(message.stream) {
      if (message.isOn) emptyList() else listOf(CallEffect.Told(CallNews.Silent(message.reason ?: "other")))
    }
    is HubMessage.Talk -> on(message.stream) { told(talk.heard(message.word, now)) }
  }

  private fun on(stream: Int, heard: () -> List<CallEffect>): List<CallEffect> =
    if (stream == this.stream) heard() else emptyList()

  private fun welcomed(features: Set<HubFeature>, now: Long): List<CallEffect> {
    if (phase != Phase.GREETING) return emptyList()
    if (!features.containsAll(setOf(HubFeature.SOUND, HubFeature.SOUND_ONLY))) return end(CallEnd.HubTooOld, now)
    phase = Phase.READY
    pingAtMs = now + PING_EVERY_MS
    return listOf(CallEffect.Told(CallNews.Ready)) + if (isAnswered) open() else emptyList()
  }

  private fun opened(message: HubMessage.Opened, now: Long): List<CallEffect> {
    if (phase != Phase.OPEN) return emptyList()
    canTalk = message.canTalk
    // A camera with no sound is back once it is open: there is nothing more to wait for.
    if (!message.hasSound) reopens = 0
    val unmutes = isUnmuteWaiting && canTalk
    isUnmuteWaiting = false
    return listOf(CallEffect.Told(CallNews.Opened(message.hasSound, message.canTalk))) +
      if (unmutes) told(talk.setMuted(false, now)) else emptyList()
  }

  /**
   * The hub has ended the stream, and its talk with it: nothing is sent. What the old stream still says is skipped by
   * its number.
   */
  private fun reopen(last: CallEnd, now: Long): List<CallEffect> {
    if (reopens >= REOPEN_MAX) return end(last, now)
    reopens += 1
    reopenAtMs = now + REOPEN_AFTER_MS
    phase = Phase.REOPENING
    talk = TalkOrder()
    soundEpoch = null
    canTalk = false
    isUnmuteWaiting = false
    return listOf(CallEffect.Told(CallNews.Reopening))
  }

  private fun open(): List<CallEffect> {
    phase = Phase.OPEN
    return listOf(CallEffect.Send(PageMessage.Open(stream, camera)))
  }

  /** Microphone, talk, stream, connection: in this order, and once. */
  private fun end(reason: CallEnd, now: Long): List<CallEffect> {
    if (phase == Phase.OVER) return emptyList()
    val talkEnd = told(if (reason == CallEnd.ConnectionLost) talk.giveUp(now) else talk.hangUp(now))
    val farewell = when {
      // It closes everything itself.
      reason is CallEnd.Goodbye -> talkEnd.filter { it != CallEffect.Send(PageMessage.TalkStop(stream)) }
      phase == Phase.CONNECTING -> talkEnd
      phase == Phase.OPEN ->
        talkEnd + CallEffect.Send(PageMessage.Close(stream)) + CallEffect.Send(PageMessage.Bye("normal"))
      else -> talkEnd + CallEffect.Send(PageMessage.Bye("normal"))
    }
    phase = Phase.OVER
    return farewell + CallEffect.CloseCarrier(LiveProtocol.CLOSE_NORMAL) + CallEffect.Told(CallNews.Ended(reason))
  }

  private fun told(effects: List<TalkEffect>): List<CallEffect> = effects.mapNotNull { effect ->
    when (effect) {
      is TalkEffect.AskSession -> CallEffect.AskTalkSession(effect.ask)
      is TalkEffect.RenewSession -> CallEffect.RenewTalkSession(effect.session, effect.ask)
      is TalkEffect.Start -> CallEffect.Send(PageMessage.TalkStart(stream, effect.session))
      is TalkEffect.Stop -> CallEffect.Send(PageMessage.TalkStop(stream))
      is TalkEffect.Voice ->
        MediaWire.voice(effect.seq, effect.timeMs, stream, effect.payload)?.let { CallEffect.SendVoice(it) }
      is TalkEffect.Told -> CallEffect.Told(CallNews.Talk(effect.state))
    }
  }
}
