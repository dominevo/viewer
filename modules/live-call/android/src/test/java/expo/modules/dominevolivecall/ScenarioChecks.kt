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
  run(file, "talk", { Asking(TalkOrder()) }) { talk, event -> talk(talk.subject, talk.asks, event) }
  run(file, "jitter", ::JitterBuffer, ::jitter)
  run(file, "call", { Asking(CallLine(42)) }) { call, event -> call(call.subject, call.asks, event) }
  run(file, "owner", ::Phone, ::owner)
  run(file, "pass", ::PassNeed, ::pass)
  checkTheNextLine()
}

private fun pass(need: PassNeed, event: Event): List<String> {
  when (event.name) {
    "own" -> need.own()
    "own-failed" -> need.ownFailed()
    "handed" -> need.handed(event.now + event.number(0))
    "refused" -> need.refused()
    "out-of-reach" -> need.reach(true)
    "reached" -> need.reach(false)
    "over" -> need.over()
    "next" -> return next(need.nextMs(event.now))
  }
  return listOf(if (need.needs(event.now)) "yes" else "no")
}

/** The whole answered call: what it is after each step. Times count from the first. */
private fun owner(phone: Phone, event: Event): List<String> {
  phone.clock.advance(1000 + event.now - phone.clock.now)
  when (event.name) {
    "prepare" -> phone.call.prepare(42, phone.hub.access)
    "opened" -> phone.carrier.emit(CarrierEvent.Opened)
    "text" -> phone.carrier.says(event.rest)
    "answer" -> phone.call.answer()
    "activated" -> phone.call.systemActivated()
    "lost" -> phone.carrier.drop()
  }
  phone.clock.settle()
  val status = phone.call.status
  val end = (status.state as? LiveCallState.Ended)?.end?.word
  return listOf(listOfNotNull(status.state.word, status.sound.word, end).joinToString(" "))
}

/** A reply to the line that was lost is not taken by the next one. */
private fun checkTheNextLine() {
  val (lost, old) = lineAtTheFirstAsk()
  lost.carrierEnded(200)
  val (next, new) = lineAtTheFirstAsk()
  expect("both lines begin at 1", old.number, new.number)
  expect("an old grant", emptyList<CallEffect>(), next.sessionGranted(Secret("old"), old, 300))
  expect("an old refusal", emptyList<CallEffect>(), next.sessionRefused(409, "busy", old, 300))
  expect(
    "the new grant", listOf(CallEffect.Send(PageMessage.TalkStart(1, Secret("new")))), next.sessionGranted(Secret("new"), new, 300),
  )
}

private fun lineAtTheFirstAsk(): Pair<CallLine, TalkAsk> {
  val line = CallLine(42)
  line.answer()
  line.carrierOpened(0)
  line.text("""{"t":"welcome","limits":{"streams":4},"features":["sound","talk","sound-only"]}""", 10)
  line.text("""{"t":"opened","stream":1,"audio":true,"talk":true}""", 20)
  return line to (line.setMuted(false, 30).last() as CallEffect.AskTalkSession).ask
}

/** The requests a subject has made, by their number. A reply names the newest, or with `#2` that one. */
private class Asks {
  private val made = mutableMapOf<Int, TalkAsk>()
  private var newest = 0

  fun take(ask: TalkAsk) {
    made[ask.number] = ask
    newest = ask.number
  }

  fun of(event: Event): TalkAsk =
    made.getValue(event.words.lastOrNull { it.startsWith("#") }?.drop(1)?.toInt() ?: newest)
}

private class Asking<T>(val subject: T, val asks: Asks = Asks())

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

private fun talk(talk: TalkOrder, asks: Asks, event: Event): List<String> {
  val now = event.now
  return when (event.name) {
    "unmute" -> talk.setMuted(false, now)
    "mute" -> talk.setMuted(true, now)
    "hang-up" -> talk.hangUp(now)
    "granted" -> talk.sessionGranted(Secret(event.words[0]), asks.of(event), now)
    "refused" -> talk.sessionRefused(event.word(0)?.toInt(), event.word(1), asks.of(event), now)
    "started" -> talk.heard(TalkWord.Started, now)
    "ack" -> talk.heard(TalkWord.Heard(event.number(0)), now)
    "hub-refused" -> talk.heard(TalkWord.Refused(event.words[0]), now)
    "hub-ended" -> talk.heard(TalkWord.Ended(event.words[0]), now)
    "voice" -> talk.voice(frame(event.number(0)), now, event.number(1))
    "tick" -> talk.tick(now)
    "voices" -> return voices(talk, now, event.number(0))
    else -> return next(talk.nextMs)
  }.map {
    if (it is TalkEffect.AskSession) asks.take(it.ask)
    if (it is TalkEffect.RenewSession) asks.take(it.ask)
    said(it)
  }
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

private fun call(call: CallLine, asks: Asks, event: Event): List<String> {
  val now = event.now
  return when (event.name) {
    "opened" -> call.carrierOpened(now)
    "lost" -> call.carrierEnded(now)
    "answer" -> call.answer()
    "unmute" -> call.setMuted(false, now)
    "mute" -> call.setMuted(true, now)
    "hang-up" -> call.hangUp(now)
    "granted" -> call.sessionGranted(Secret(event.words[0]), asks.of(event), now)
    "voice" -> call.voice(frame(event.number(0)), now, event.number(1))
    "text" -> call.text(event.rest, now)
    "bytes" -> call.binary(fromHex(event.words.joinToString("")))
    "tick" -> call.tick(now)
    "skipped" -> return listOf("${call.skipped}")
    else -> return next(call.nextMs)
  }.map {
    if (it is CallEffect.AskTalkSession) asks.take(it.ask)
    if (it is CallEffect.RenewTalkSession) asks.take(it.ask)
    said(it)
  }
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
  is CallNews.Reopening -> "reopening"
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
