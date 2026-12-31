package expo.modules.dominevolivecall

import java.io.File
import kotlin.random.Random
import kotlin.system.exitProcess

/**
 * The checks of this module on a plain JVM: no Gradle, no test library, as for `dominevo-device-key`.
 * `scripts/check-kotlin.mjs` compiles and runs them. The arguments are the folder of
 * the vectors, and the address and the authority of `scripts/test-server.mjs`.
 */
private var failures = 0
private var checks = 0

internal fun expect(name: String, expected: Any?, actual: Any?) {
  checks += 1
  if (expected == actual) return
  failures += 1
  System.err.println("FAIL $name:\n  expected ${expected.toString().take(300)}\n  got      ${actual.toString().take(300)}")
}

/** One scenario by name: an exception in it is its failure, and the others still run. */
internal fun test(name: String, run: () -> Unit) {
  val before = failures
  try {
    run()
  } catch (error: Exception) {
    failures += 1
    System.err.println("FAIL $name: $error")
  }
  if (failures > before) System.err.println("  in: $name")
}

internal typealias Fields = Map<String, Any?>

internal fun hex(bytes: ByteArray?): String? = bytes?.joinToString("") { "%02x".format(it) }
internal fun fromHex(text: String): ByteArray = text.chunked(2).map { it.toInt(16).toByte() }.toByteArray()

private fun Any?.fields(): Fields = (this as Map<*, *>).entries.associate { (key, value) -> key as String to value }
private fun Any?.list(): List<Any?> = (this as List<*>).also { check(it.isNotEmpty()) }
private fun Fields.text(name: String): String = getValue(name) as String
private fun Fields.whole(name: String): Long = (getValue(name) as Double).toLong()
private fun file(folder: String, name: String): Fields = checkNotNull(Json.parse(File(folder, name).readText())) { name }.value.fields()

/** The outcome of a reader next to what the code of the hub said. */
private fun <V> compare(vector: Fields, reading: Reading<V, String>, taken: (V) -> Unit) {
  val name = vector.text("name")
  when (reading) {
    is Reading.Refused -> expect(name, vector["refused"], reading.reason)
    is Reading.Taken -> if ("refused" in vector) expect(name, vector["refused"], "taken") else taken(reading.value)
  }
}

private fun <V, R> Reading<V, R>.worded(word: (R) -> String): Reading<V, String> = when (this) {
  is Reading.Taken -> this
  is Reading.Refused -> Reading.Refused(word(reason))
}

private fun checkNamesAndSizes(file: Fields) {
  val limits = file["limits"].fields()
  expect("subprotocol", limits["subprotocol"], LiveProtocol.SUBPROTOCOL)
  expect("route", limits["route"], LiveProtocol.ROUTE)
  val sizes = mapOf(
    "headerBytes" to LiveProtocol.HEADER_BYTES, "messageMaxBytes" to LiveProtocol.MESSAGE_MAX_BYTES,
    "textMaxChars" to LiveProtocol.TEXT_MAX_CHARS, "offerMaxChars" to LiveProtocol.OFFER_MAX_CHARS,
    "channelOpenMaxMs" to LiveProtocol.CHANNEL_OPEN_MAX_MS, "voiceFrameBytes" to VoiceRate.FRAME_BYTES,
    "voiceLateMaxMs" to VoiceRate.LATE_MAX_MS,
  )
  for ((name, size) in sizes) expect(name, limits.whole(name), size.toLong())
  val codes = limits["closeCodes"].fields()
  expect("normal", codes.whole("normal"), LiveProtocol.CLOSE_NORMAL.toLong())
  expect("protocol-error", codes.whole("protocol-error"), LiveProtocol.CLOSE_PROTOCOL_ERROR.toLong())
  val words = mapOf(
    "bye" to Words.BYE, "refusal" to Words.REFUSAL, "state" to Words.STATE, "ended" to Words.ENDED,
    "silence" to Words.SILENCE, "talkEnd" to Words.TALK_END,
  )
  expect("words", file["words"].fields().mapValues { it.value.list().toSet() }, words)
}

private fun checkVoice(file: Fields) {
  for (vector in file["voice"].list().map { it.fields() }) {
    val message = MediaWire.voice(
      vector.whole("seq"), vector.whole("timeMs"), vector.whole("stream").toInt(), fromHex(vector.text("payload")),
    )
    expect(vector.text("name"), vector["message"], hex(message))
  }
  val frame = ByteArray(VoiceRate.FRAME_BYTES) { 1 }
  expect("a whole frame", true, MediaWire.voice(0, 0, 1, frame) != null)
  expect("too long a frame", null, MediaWire.voice(0, 0, 1, frame + 1))
  expect("no frame", null, MediaWire.voice(0, 0, 1, ByteArray(0)))
  expect("stream 0", null, MediaWire.voice(0, 0, 0, frame))
  expect("stream 65536", null, MediaWire.voice(0, 0, 0x10000, frame))
  expect("a number below 0", null, MediaWire.voice(-1, 0, 1, frame))
  expect("a time below 0", null, MediaWire.voice(0, -1, 1, frame))
}

private fun checkBinary(file: Fields) {
  for (vector in file["read"].list().map { it.fields() }) {
    val name = vector.text("name")
    val message = fromHex(vector.text("message")) + ByteArray(vector.whole("zeros").toInt())
    compare(vector, MediaWire.read(message).worded { it.word }) { read ->
      val header = vector["header"].fields()
      expect(name, header["kind"], read.header.kind.name.lowercase().replace('_', '-'))
      expect(name, header["flags"].fields()["discontinuity"], read.header.isAfterJump)
      expect(name, header.whole("seq"), read.header.seq)
      expect(name, header.whole("timeMs"), read.header.timeMs)
      expect(name, header.whole("ptsMinusDtsMs"), read.header.ptsMinusDtsMs.toLong())
      expect(name, header.whole("epoch"), read.header.epoch.toLong())
      expect(name, header.whole("run"), read.header.run.toLong())
      expect(name, header.whole("stream"), read.header.stream.toLong())
      expect(name, hex(message.takeLast(vector.whole("payloadBytes").toInt()).toByteArray()), hex(read.payload))
    }
  }
  for (vector in file["audioConfig"].list().map { it.fields() }) {
    val name = vector.text("name")
    compare(vector, SoundConfig.read(fromHex(vector.text("bytes"))).worded { it.word }) { config ->
      val expected = vector["config"].fields()
      expect(name, expected.whole("channels"), config.channels.toLong())
      expect(name, expected.whole("sampleRate"), config.sampleRate.toLong())
      expect(name, expected["codecString"], config.codecString)
      expect(name, expected["specificConfig"], hex(config.specificConfig))
    }
  }
  val thrown = runCatching {
    repeat(20_000) {
      val bytes = Random.nextBytes(Random.nextInt(65))
      if (bytes.isNotEmpty() && Random.nextBoolean()) bytes[0] = Random.nextInt(1, 7).toByte()
      MediaWire.read(bytes)
      if (bytes.isNotEmpty()) bytes[0] = 1
      SoundConfig.read(bytes)
    }
  }.exceptionOrNull()
  expect("no bytes make the reader throw", null, thrown)
}

private fun fieldsOf(message: HubMessage): Fields = when (message) {
  is HubMessage.Welcome -> mapOf(
    "t" to "welcome", "streams" to message.streams.toDouble(),
    "features" to HubFeature.entries.filter { it in message.features }.map { it.word },
  )
  is HubMessage.Pong -> mapOf("t" to "pong", "id" to message.id.toDouble())
  is HubMessage.Bye -> mapOf("t" to "bye", "reason" to message.reason)
  is HubMessage.Opened ->
    mapOf("t" to "opened", "stream" to message.stream.toDouble(), "audio" to message.hasSound, "talk" to message.canTalk)
  is HubMessage.Refused -> mapOf(
    "t" to "refused", "stream" to message.stream.toDouble(), "command" to message.command, "reason" to message.reason,
    "retryAfterS" to message.retryAfterS?.toDouble(),
  )
  is HubMessage.State -> mapOf("t" to "state", "stream" to message.stream.toDouble(), "state" to message.word)
  is HubMessage.Ended -> mapOf("t" to "ended", "stream" to message.stream.toDouble(), "reason" to message.reason)
  is HubMessage.Audio ->
    mapOf("t" to "audio", "stream" to message.stream.toDouble(), "on" to message.isOn, "reason" to message.reason)
  is HubMessage.Talk -> mapOf("stream" to message.stream.toDouble()) + when (val word = message.word) {
    is TalkWord.Started -> mapOf("t" to "talk.started")
    is TalkWord.Refused -> mapOf("t" to "talk.refused", "reason" to word.reason)
    is TalkWord.Heard -> mapOf("t" to "talk.ack", "seq" to word.seq.toDouble())
    is TalkWord.Ended -> mapOf("t" to "talk.ended", "reason" to word.reason)
  }
}

private fun checkText(file: Fields) {
  for (vector in file["hubText"].list().map { it.fields() }) {
    val filler = "x".repeat((vector["x"] as Double? ?: 0.0).toInt())
    compare(vector, HubMessage.read(vector.text("text").replace("§", filler)).worded { it.word }) { message ->
      expect(vector.text("name"), vector["message"], fieldsOf(message))
    }
  }
  val messages = listOf(
    PageMessage.Hello, PageMessage.Ping(7), PageMessage.Open(1, 42), PageMessage.TalkStart(1, Secret("a \"sid\"/\\ é")),
    PageMessage.TalkStop(1), PageMessage.Close(1), PageMessage.Bye("normal"), PageMessage.Bye("protocol-error"),
  )
  expect("text of a phone", file["pageText"], messages.map { Json.parse(it.text)?.value })
  // The platform's reader takes them; the hub does not.
  for (text in listOf("{'a':1}", "{\"a\":1,}", "[1,]", "{\"a\"}", "\"\\x\"", "\"\\u12g4\"", "[", "\"", "+1", "1.", "nul", "[".repeat(100_000))) {
    expect("not JSON: ${text.take(12)}", null, Json.parse(text))
  }
}

private fun checkMuLaw(file: Fields) {
  val muLaw = file["muLaw"].fields()
  val samples = muLaw["samples"].list().map { (it as Double).toInt().toShort() }
  expect("mu-law", muLaw["encoded"], hex(samples.map(MuLaw::encode).toByteArray()))
  expect("back", muLaw["decoded"].list().map { (it as Double).toInt() }, (0..255).map { MuLaw.decode(it.toByte()).toInt() })
}

private fun checkFrames() {
  val framer = VoiceFramer()
  expect("not a frame yet", 0, framer.add(ShortArray(319), 1000).size)
  // 1 + 640 samples more: two whole frames, and one sample stays.
  val frames = framer.add(ShortArray(322) { 1000 }, 1040)
  expect("two frames", listOf(320, 320), frames.map { it.payload.size })
  expect("their times", listOf(960L, 1000L), frames.map { it.spokenAtMs })
  expect("their voice", "ff".repeat(319) + hex(byteArrayOf(MuLaw.encode(1000))), hex(frames.first().payload))
  framer.clear()
  expect("begins anew", 0, framer.add(ShortArray(319), 2000).size)
  expect("with new words", "ff".repeat(320), hex(framer.add(ShortArray(1), 2000).firstOrNull()?.payload))
  val buffer = JitterBuffer()
  for (index in 0 until 500) buffer.arrived(SoundFrame(index / 5L, 1, 1, false, ByteArray(0)), 0)
  expect("the buffer holds no more than it must", JitterBuffer.FRAMES_MAX, buffer.depth)
}

private fun checkSecret() {
  val secret = Secret("s3cr3t")
  val effect = CallEffect.Send(PageMessage.TalkStart(1, secret))
  for (text in listOf("$secret", "$effect", "${listOf(secret)}", "${CallEffect.RenewTalkSession(secret, TalkAsk(Any(), 1))}", "${TalkEffect.Start(secret)}")) {
    expect("a secret says nothing of itself", false, "s3cr3t" in text)
  }
}

fun main(arguments: Array<String>) {
  val (folder, server, authority) = arguments
  val file = file(folder, "protocol.json")
  checkNamesAndSizes(file)
  checkVoice(file)
  checkBinary(file)
  checkText(file)
  checkMuLaw(file)
  checkFrames()
  checkSecret()
  checkScenarios(file(folder, "scenarios.json"))
  checkCarriers(File(folder), server, File(authority))
  checkLiveCall()
  checkLiveCallPrivacy()
  checkDoorbellCalls()
  checkPasses(File(folder))
  checkNeedsPass()
  checkAudio()
  checkRingHost()
  checkRingRules()
  println("$checks checks, $failures failed")
  // The libraries of the carriers keep threads.
  exitProcess(if (failures == 0) 0 else 1)
}
