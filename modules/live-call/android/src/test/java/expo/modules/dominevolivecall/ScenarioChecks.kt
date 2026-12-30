package expo.modules.dominevolivecall

/** `vectors/scenarios.json`: the same steps and the same outcomes as in Swift. */
private class Event(line: String) {
  private val parts = line.split(" ")
  val now = parts[0].toLong()
  val name = parts[1]
  val words = parts.drop(2)
  val rest = words.joinToString(" ")

  fun number(index: Int): Long = words.getOrNull(index)?.toLong() ?: 0
  fun word(index: Int): String? = words[index].takeIf { it != "-" }
}

internal fun checkScenarios(file: Fields) {
  run(file, "talk", ::TalkOrder, ::talk)
  run(file, "jitter", ::JitterBuffer, ::jitter)
  run(file, "call", { CallLine(42) }, ::call)
}

private fun <T> run(file: Fields, part: String, make: () -> T, step: (T, Event) -> List<String>) {
  for (scenario in file[part] as List<*>) {
    val fields = scenario as Map<*, *>
    val subject = make()
    for (line in fields["steps"] as List<*>) {
      val words = (line as List<*>).filterIsInstance<String>()
      expect("${fields["name"]}: ${words.first()}", words.drop(1), step(subject, Event(words.first())))
    }
  }
}

private fun frame(spokenAtMs: Long) = VoiceFrame(ByteArray(VoiceRate.FRAME_BYTES) { 0x11 }, spokenAtMs)
private fun next(ms: Long?): List<String> = listOf(ms?.toString() ?: "-")

private fun jitter(buffer: JitterBuffer, event: Event): List<String> = when (event.name) {
  "frame" -> {
    val frame = SoundFrame(
      event.number(0), event.number(1).toInt(), event.number(2).toInt(), isAfterJump = event.words.size > 3, ByteArray(0),
    )
    listOf(if (buffer.arrived(frame, event.now)) "kept" else "dropped")
  }
  "due" -> buffer.due(event.now).map { "${it.timeMs}" }
  else -> next(buffer.nextAtMs)
}

private fun talk(talk: TalkOrder, event: Event): List<String> {
  val now = event.now
  return when (event.name) {
    "unmute" -> talk.setMuted(false, now)
    "mute" -> talk.setMuted(true, now)
    "hang-up" -> talk.hangUp(now)
    "granted" -> talk.sessionGranted(Secret(event.words[0]), now)
    "refused" -> talk.sessionRefused(event.word(0)?.toInt(), event.word(1), now)
    "started" -> talk.heard(TalkWord.Started, now)
    "ack" -> talk.heard(TalkWord.Heard(event.number(0)), now)
    "hub-refused" -> talk.heard(TalkWord.Refused(event.words[0]), now)
    "hub-ended" -> talk.heard(TalkWord.Ended(event.words[0]), now)
    "voice" -> talk.voice(frame(event.number(0)), now, event.number(1))
    "tick" -> talk.tick(now)
    "voices" -> return voices(talk, now, event.number(0))
    else -> return next(talk.nextMs)
  }.map(::said)
}

/** One frame every 40 ms. Two or more that went one after the other are one entry. */
private fun voices(talk: TalkOrder, from: Long, end: Long): List<String> {
  val said = mutableListOf<String>()
  val row = mutableListOf<TalkEffect.Voice>()
  fun close() {
    if (row.isNotEmpty()) said += if (row.size > 1) "voices ${row.first().seq}-${row.last().seq}" else said(row.first())
    row.clear()
  }
  for (now in from until end step 40) {
    val effects = talk.voice(frame(now), now, 0)
    if (effects.isEmpty()) close()
    for (effect in effects) {
      if (effect is TalkEffect.Voice) {
        row += effect
      } else {
        close()
        said += "@$now ${said(effect)}"
      }
    }
  }
  close()
  return said
}

private fun said(effect: TalkEffect): String = when (effect) {
  is TalkEffect.AskSession -> "ask"
  is TalkEffect.RenewSession -> "renew ${effect.session.exposed}"
  is TalkEffect.Start -> "start ${effect.session.exposed}"
  is TalkEffect.Stop -> "stop"
  is TalkEffect.Voice -> "voice ${effect.seq} ${effect.timeMs} ${hex(effect.payload.copyOf(1))}"
  is TalkEffect.Told -> "told ${said(effect.state)}"
}

private fun said(state: TalkState): String = when (state) {
  is TalkState.Asking -> "asking"
  is TalkState.Talking -> "talking"
  is TalkState.Refused -> "refused ${state.reason.word}"
  is TalkState.Ended -> "ended ${state.reason.word}"
}

private fun call(call: CallLine, event: Event): List<String> {
  val now = event.now
  return when (event.name) {
    "opened" -> call.carrierOpened(now)
    "lost" -> call.carrierEnded()
    "answer" -> call.answer()
    "unmute" -> call.setMuted(false, now)
    "mute" -> call.setMuted(true, now)
    "hang-up" -> call.hangUp(now)
    "granted" -> call.sessionGranted(Secret(event.words[0]), now)
    "voice" -> call.voice(frame(event.number(0)), now, event.number(1))
    "text" -> call.text(event.rest, now)
    "bytes" -> call.binary(fromHex(event.words.joinToString("")))
    "tick" -> call.tick(now)
    "skipped" -> return listOf("${call.skipped}")
    else -> return next(call.nextMs)
  }.map(::said)
}

private fun said(effect: CallEffect): String = when (effect) {
  is CallEffect.Send -> "send ${(Json.parse(effect.message.text)?.value as Map<*, *>)["t"]}"
  is CallEffect.SendVoice -> when (val read = MediaWire.read(effect.message)) {
    is Reading.Taken -> "voice ${read.value.header.seq} ${read.value.header.timeMs}"
    is Reading.Refused -> "voice ?"
  }
  is CallEffect.CloseCarrier -> "close ${effect.code}"
  is CallEffect.AskTalkSession -> "ask"
  is CallEffect.RenewTalkSession -> "renew ${effect.session.exposed}"
  is CallEffect.Config -> "config ${effect.config.sampleRate} ${effect.config.channels}"
  is CallEffect.Sound -> "sound ${effect.frame.timeMs}"
  is CallEffect.Told -> "told ${said(effect.news)}"
}

private fun said(news: CallNews): String = when (news) {
  is CallNews.Ready -> "ready"
  is CallNews.Opened -> "opened ${news.hasSound} ${news.canTalk}"
  is CallNews.State -> "state ${news.word}"
  is CallNews.Silent -> "silent ${news.reason}"
  is CallNews.Talk -> "talk ${said(news.state)}"
  is CallNews.Ended -> "ended " + when (val end = news.reason) {
    is CallEnd.HungUp -> "hung-up"
    is CallEnd.HubTooOld -> "hub-too-old"
    is CallEnd.NoAnswer -> "no-answer"
    is CallEnd.ConnectionLost -> "connection-lost"
    is CallEnd.Goodbye -> "goodbye ${end.reason}"
    is CallEnd.Refused -> "refused ${end.reason}"
    is CallEnd.Ended -> "ended ${end.reason}"
  }
}
