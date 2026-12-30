package expo.modules.dominevolivecall

enum class HubFeature(val word: String) {
  SOUND("sound"),
  TALK("talk"),
  /** A stream without pictures. A hub that does not say it would send a video nobody looks at. */
  SOUND_ONLY("sound-only"),
}

enum class TextRefusal(val word: String) {
  TOO_LARGE("too-large"),
  NOT_JSON("not-json"),
  /** Skip it: a later version sent it, or it is not for a call. */
  UNKNOWN_MESSAGE("unknown-message"),
  INVALID("invalid"),
}

sealed interface TalkWord {
  data object Started : TalkWord
  data class Refused(val reason: String) : TalkWord
  /** The newest frame the hub has read. */
  data class Heard(val seq: Long) : TalkWord
  data class Ended(val reason: String) : TalkWord
}

/** What the hub says as text, as far as a call listens. A field that is not used here is not looked at. */
sealed interface HubMessage {
  data class Welcome(val streams: Long, val features: Set<HubFeature>) : HubMessage
  data class Pong(val id: Long) : HubMessage
  data class Bye(val reason: String) : HubMessage
  data class Opened(val stream: Int, val hasSound: Boolean, val canTalk: Boolean) : HubMessage
  data class Refused(val stream: Int, val command: String, val reason: String, val retryAfterS: Long?) : HubMessage
  data class State(val stream: Int, val word: String) : HubMessage
  /** `fallback`: the hub says the client should look for another way, `false` that the same one may work again. */
  data class Ended(val stream: Int, val reason: String, val fallback: Boolean?) : HubMessage
  data class Audio(val stream: Int, val isOn: Boolean, val reason: String?) : HubMessage
  data class Talk(val stream: Int, val word: TalkWord) : HubMessage

  companion object {
    /**
     * Reads one message. A word that is not known becomes `other`: hub and app are released apart, and the message that
     * carries it must not be lost with it.
     */
    fun read(text: String): Reading<HubMessage, TextRefusal> {
      if (text.length > LiveProtocol.TEXT_MAX_CHARS) return Reading.Refused(TextRefusal.TOO_LARGE)
      val json = Json.parse(text) ?: return Reading.Refused(TextRefusal.NOT_JSON)
      val fields = json.value as? Map<*, *> ?: return Reading.Refused(TextRefusal.INVALID)
      val name = (fields["t"] as? String)?.takeIf { it.isNotEmpty() } ?: return Reading.Refused(TextRefusal.INVALID)
      val reader = READERS[name] ?: return Reading.Refused(TextRefusal.UNKNOWN_MESSAGE)
      return reader(JsonFields(fields))?.let { Reading.Taken(it) } ?: Reading.Refused(TextRefusal.INVALID)
    }

    private val READERS: Map<String, (JsonFields) -> HubMessage?> = mapOf(
      "welcome" to { fields ->
        fields.inner("limits")?.whole("streams", from = 1)?.let { streams ->
          val words = fields.words("features").orEmpty()
          Welcome(streams, HubFeature.entries.filter { it.word in words }.toSet())
        }
      },
      "pong" to { fields -> fields.counter("id")?.let(::Pong) },
      "bye" to { fields -> fields.word("reason", Words.BYE)?.let(::Bye) },
      "opened" to { fields ->
        val audio = fields.flag("audio")
        val talk = fields.flag("talk")
        fields.stream?.let { if (audio == null || talk == null) null else Opened(it, audio, talk) }
      },
      "refused" to { fields ->
        val command = fields.text("command", max = 64)
        val reason = fields.word("reason", Words.REFUSAL)
        fields.stream?.let {
          if (command == null || reason == null) null else Refused(it, command, reason, fields.whole("retryAfterS", from = 1))
        }
      },
      "state" to { fields -> onStream(fields, fields.word("state", Words.STATE), ::State) },
      "ended" to { fields ->
        onStream(fields, fields.word("reason", Words.ENDED)) { stream, reason -> Ended(stream, reason, fields.flag("fallback")) }
      },
      "audio" to { fields ->
        onStream(fields, fields.flag("on")) { stream, isOn ->
          if (fields.isNull("reason")) Audio(stream, isOn, null)
          else fields.word("reason", Words.SILENCE)?.let { Audio(stream, isOn, it) }
        }
      },
      "talk.started" to { fields -> fields.stream?.let { Talk(it, TalkWord.Started) } },
      "talk.refused" to { fields ->
        onStream(fields, fields.word("reason", Words.REFUSAL)) { stream, reason -> Talk(stream, TalkWord.Refused(reason)) }
      },
      "talk.ack" to { fields -> onStream(fields, fields.counter("seq")) { stream, seq -> Talk(stream, TalkWord.Heard(seq)) } },
      "talk.ended" to { fields ->
        onStream(fields, fields.word("reason", Words.TALK_END)) { stream, reason -> Talk(stream, TalkWord.Ended(reason)) }
      },
    )

    private fun <T : Any> onStream(fields: JsonFields, value: T?, make: (Int, T) -> HubMessage?): HubMessage? {
      val stream = fields.stream ?: return null
      return value?.let { make(stream, it) }
    }
  }
}

/** The words of the protocol, each list with its place. */
internal object Words {
  val BYE = setOf(
    "normal", "access-changed", "signed-out", "credential-expired", "hub-stopping", "peer-stalled", "protocol-error",
    "ids-used-up",
  )
  val REFUSAL = setOf(
    "bad-request", "battery-asleep", "battery-unavailable", "busy", "capacity", "codec-unasked", "codec-unsupported",
    "command-unsupported", "expired", "invalid", "not-found", "producer-failed", "rate-limited", "revoked", "rotated",
    "scope", "session-gone", "source-unavailable", "talk-unsupported",
  )
  val STATE = setOf("waking", "loading", "converting", "live", "playing", "paused")
  val ENDED = setOf("closed", "clip-end", "recording-end", "source-lost", "failed")
  val SILENCE = setOf("not-asked", "no-track", "unsupported-codec", "rate", "failed")
  val TALK_END = setOf("stopped", "silence", "time-limit", "session-gone", "access-changed", "failed")
}

/** What a call says as text. The hub calls every client a page. */
sealed interface PageMessage {
  data object Hello : PageMessage
  data class Ping(val id: Int) : PageMessage
  /** The live sound of a camera, without its pictures. */
  data class Open(val stream: Int, val camera: Int) : PageMessage
  data class TalkStart(val stream: Int, val session: Secret) : PageMessage
  data class TalkStop(val stream: Int) : PageMessage
  data class Close(val stream: Int) : PageMessage
  data class Bye(val reason: String) : PageMessage

  val text: String
    get() = when (this) {
      is Hello -> """{"t":"hello","caps":[]}"""
      is Ping -> """{"t":"ping","id":$id}"""
      is Open ->
        """{"t":"open","stream":$stream,"camera":$camera,"start":{"kind":"live","intent":"play"},""" +
          """"profile":"low","accept":{"yes":[],"no":[]},"audio":true,"talk":true,"pictures":false}"""
      is TalkStart -> """{"t":"talk.start","stream":$stream,"talkSid":${Json.quoted(session.exposed)}}"""
      is TalkStop -> """{"t":"talk.stop","stream":$stream}"""
      is Close -> """{"t":"close","stream":$stream}"""
      is Bye -> """{"t":"bye","reason":${Json.quoted(reason)}}"""
    }
}
