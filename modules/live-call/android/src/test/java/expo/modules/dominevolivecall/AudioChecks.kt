package expo.modules.dominevolivecall

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import kotlin.math.sqrt

private class FakeDevices : AudioDevices {
  override var mayRecord = true
  var decoderAsks = 0
  var playerAsks = 0
  var recorderAsks = 0
  var hasDecoder = true
  var isThrowing = false
  var refusedRates = emptySet<Int>()
  var isPlayerDead = false
  var hasRecorder = true
  var recorderThrows: RuntimeException? = null
  /** What the decoder gives: its own rate and channels, whatever the config said. */
  var out: Pair<Int, Int>? = null
  val written = mutableListOf<Pair<Int, ShortArray>>()
  var liveDecoders = 0
  var livePlayers = 0
  var liveRecorders = 0
  var recorderReleases = 0
  var says: ((RecorderEvent) -> Unit)? = null

  override fun decoder(config: SoundConfig): DecoderDevice? {
    decoderAsks += 1
    if (!hasDecoder) return null
    liveDecoders += 1
    return object : DecoderDevice {
      override fun decode(frame: ByteArray): List<Pcm> {
        if (isThrowing) throw IllegalStateException("codec")
        val (rate, channels) = out ?: (config.sampleRate to config.channels)
        return listOf(Pcm(ShortArray(4 * channels) { (if (it % 2 == 0) 100 else 300).toShort() }, rate, channels))
      }

      override fun release() {
        liveDecoders -= 1
      }
    }
  }

  override fun player(sampleRate: Int): PlayerDevice? {
    playerAsks += 1
    if (sampleRate in refusedRates) return null
    livePlayers += 1
    return object : PlayerDevice {
      override fun write(samples: ShortArray): Boolean {
        if (isPlayerDead) return false
        written.add(sampleRate to samples)
        return true
      }

      override fun release() {
        livePlayers -= 1
      }
    }
  }

  override fun recorder(events: (RecorderEvent) -> Unit): RecorderDevice? {
    recorderAsks += 1
    recorderThrows?.let { throw it }
    if (!hasRecorder) return null
    says = events
    liveRecorders += 1
    return object : RecorderDevice {
      override fun release() {
        liveRecorders -= 1
        recorderReleases += 1
      }
    }
  }
}

private fun config(rate: Int = 32_000, channels: Int = 1, codec: String = "mp4a.40.2"): SoundConfig {
  val name = codec.toByteArray()
  val head = byteArrayOf(1, channels.toByte(), name.size.toByte(), 2, 0, 0, (rate shr 8).toByte(), rate.toByte())
  return (SoundConfig.read(head + name + byteArrayOf(0x12, 0x88.toByte())) as Reading.Taken).value
}

private class Rig {
  val devices = FakeDevices()
  val routes = mutableListOf<CallRoute>()
  val heard = mutableListOf<CallAudioEvent>()
  val audio = EngineCallAudio(devices, { it() }, routes::add)
  val results = mutableListOf<MicrophoneStart>()

  fun start() = audio.start { heard.add(it) }
  fun open() = audio.openMicrophone { results.add(it) }
  val voice: List<Short>
    get() = heard.filterIsInstance<CallAudioEvent.Microphone>().flatMap { it.samples.toList() }

  fun tone(hz: Double, rate: Int, pieces: Int = 50) {
    val size = rate / 50
    repeat(pieces) { piece ->
      val samples = ShortArray(size) { (16_384 * sin(2 * PI * hz * (piece * size + it) / rate)).toInt().toShort() }
      devices.says?.invoke(RecorderEvent.Heard(samples, rate, 20))
    }
  }
}

private fun pitch(samples: List<Short>, rate: Double): Double {
  val rising = (1 until samples.size).filter { samples[it - 1] < 0 && samples[it] >= 0 }
  if (rising.size < 2) return 0.0
  return (rising.size - 1) * rate / (rising.last() - rising.first())
}

private fun loudness(samples: List<Short>): Double =
  sqrt(samples.sumOf { (it / 32_768.0) * (it / 32_768.0) } / maxOf(1, samples.size))

internal fun checkAudio() {
  checkPlaying()
  checkRecording()
  checkConversion()
}

private fun checkPlaying() {
  val frame = byteArrayOf(1, 2, 3)

  test("nothing is made before a frame or an unmute") {
    val rig = Rig()
    rig.audio.sound(config())
    expect("not started", false, rig.audio.play(frame))
    rig.open()
    expect("no microphone without a start", listOf(MicrophoneStart.FAILED), rig.results)
    rig.start()
    expect("nothing", listOf(0, 0, 0), listOf(rig.devices.decoderAsks, rig.devices.playerAsks, rig.devices.recorderAsks))
    expect("an empty frame", false, rig.audio.play(ByteArray(0)))
  }

  test("frames are played at the decoder's rate and as one channel") {
    val rig = Rig()
    rig.start()
    rig.audio.sound(config(channels = 2))
    rig.devices.out = 44_100 to 2
    expect("taken", true, rig.audio.play(frame))
    expect("rate", 44_100, rig.devices.written.last().first)
    expect("folded", List(4) { 200.toShort() }, rig.devices.written.last().second.toList())
  }

  test("a new config in the middle of the call is played at its own rate") {
    val rig = Rig()
    rig.start()
    for (rate in listOf(32_000, 16_000, 48_000)) {
      rig.audio.sound(config(rate))
      rig.audio.play(frame)
      expect("rate", rate, rig.devices.written.last().first)
      expect("one of each", listOf(1, 1), listOf(rig.devices.liveDecoders, rig.devices.livePlayers))
    }
  }

  test("the config is kept over a stop and a start and a stop lets go once") {
    val rig = Rig()
    rig.audio.sound(config())
    rig.start()
    rig.audio.play(frame)
    rig.audio.stop()
    rig.audio.stop()
    expect("gone", listOf(0, 0), listOf(rig.devices.liveDecoders, rig.devices.livePlayers))
    expect("nothing after a stop", false, rig.audio.play(frame))
    rig.start()
    expect("taken", true, rig.audio.play(frame))
  }

  test("a sound that cannot be decoded is left alone until another config") {
    for (case in listOf("codec", "none", "throws", "rate")) {
      val rig = Rig()
      rig.start()
      if (case == "none") rig.devices.hasDecoder = false
      if (case == "throws") rig.devices.isThrowing = true
      if (case == "rate") rig.devices.refusedRates = setOf(32_000)
      rig.audio.sound(config(codec = if (case == "codec") "opus" else "mp4a.40.2"))
      repeat(50) { expect("$case not taken", false, rig.audio.play(frame)) }
      expect("$case decoders", if (case == "codec") 0 else 1, rig.devices.decoderAsks)
      expect("$case players", if (case == "rate") 1 else 0, rig.devices.playerAsks)
      expect("$case held", listOf(0, 0), listOf(rig.devices.liveDecoders, rig.devices.livePlayers))
      rig.devices.hasDecoder = true
      rig.devices.isThrowing = false
      rig.audio.sound(config(16_000))
      expect("$case again", true, rig.audio.play(frame))
    }
  }

  test("a player that dies is made again only so often") {
    val rig = Rig()
    rig.start()
    rig.audio.sound(config())
    rig.devices.isPlayerDead = true
    repeat(50) { rig.audio.play(frame) }
    expect("made", 3, rig.devices.playerAsks)
    expect("none held", 0, rig.devices.livePlayers)
  }

  test("the route is handed on") {
    val rig = Rig()
    rig.audio.setRoute(CallRoute.SPEAKER)
    expect("route", listOf(CallRoute.SPEAKER), rig.routes)
  }
}

private fun checkRecording() {
  test("the recorder is there from the first open to the close") {
    val rig = Rig()
    rig.start()
    rig.open()
    rig.open()
    expect("open", listOf(MicrophoneStart.OPEN, MicrophoneStart.OPEN), rig.results)
    expect("one", 1, rig.devices.recorderAsks)
    rig.tone(600.0, 16_000)
    expect("heard", true, rig.voice.size > 6000)
    val late = rig.devices.says
    rig.audio.closeMicrophone()
    rig.audio.closeMicrophone()
    rig.audio.stop()
    expect("released once", 1, rig.devices.recorderReleases)
    val before = rig.heard.size
    late?.invoke(RecorderEvent.Heard(ShortArray(320) { 1000 }, 16_000, 20))
    late?.invoke(RecorderEvent.Silenced(true))
    expect("nothing after the close", before, rig.heard.size)
  }

  test("what a closed recorder says is not the next one's") {
    val rig = Rig()
    rig.start()
    rig.open()
    val old = rig.devices.says
    rig.audio.closeMicrophone()
    rig.open()
    old?.invoke(RecorderEvent.Silenced(true))
    expect("nothing", 0, rig.heard.size)
  }

  test("without permission it still plays and says denied") {
    val rig = Rig()
    rig.devices.mayRecord = false
    rig.start()
    rig.open()
    expect("denied", listOf(MicrophoneStart.DENIED), rig.results)
    expect("none", 0, rig.devices.recorderAsks)
    rig.audio.sound(config())
    expect("plays", true, rig.audio.play(byteArrayOf(1)))
  }

  test("a permission that is withdrawn is said by the next open") {
    val rig = Rig()
    rig.start()
    rig.open()
    rig.devices.mayRecord = false
    rig.devices.says?.invoke(RecorderEvent.Failed)
    expect("a change", CallAudioEvent.Changed, rig.heard.last())
    expect("released", 0, rig.devices.liveRecorders)
    rig.open()
    expect("denied", MicrophoneStart.DENIED, rig.results.last())
  }

  test("a recorder that cannot be made says so") {
    val rig = Rig()
    rig.start()
    rig.devices.hasRecorder = false
    rig.open()
    rig.devices.recorderThrows = IllegalStateException()
    rig.open()
    rig.devices.recorderThrows = SecurityException()
    rig.open()
    expect("said", listOf(MicrophoneStart.FAILED, MicrophoneStart.FAILED, MicrophoneStart.DENIED), rig.results)
  }

  test("a recorder that keeps stopping is given up") {
    val rig = Rig()
    rig.start()
    repeat(10) {
      rig.open()
      rig.devices.says?.invoke(RecorderEvent.Failed)
      rig.start()
    }
    expect("made", 3, rig.devices.recorderAsks)
    expect("then failed", MicrophoneStart.FAILED, rig.results.last())
  }

  test("a silenced microphone is told") {
    val rig = Rig()
    rig.start()
    rig.open()
    rig.devices.says?.invoke(RecorderEvent.Silenced(true))
    rig.devices.says?.invoke(RecorderEvent.Silenced(false))
    expect("told", listOf(CallAudioEvent.Silenced(true), CallAudioEvent.Silenced(false)), rig.heard)
  }
}

private fun checkConversion() {
  test("the microphone becomes sixteen bit at eight kilohertz") {
    for (rate in listOf(8_000, 16_000, 44_100, 48_000)) {
      val rig = Rig()
      rig.start()
      rig.open()
      rig.tone(600.0, rate)
      val voice = rig.voice
      expect("$rate count", true, abs(voice.size - 8000) < 80)
      val middle = voice.subList(800, 7200)
      expect("$rate pitch", true, abs(pitch(middle, 8000.0) - 600) < 6)
      expect("$rate loudness", true, abs(loudness(middle) - 0.354) < 0.02)
    }
  }

  test("what eight kilohertz cannot hold is taken away") {
    val rig = Rig()
    rig.start()
    rig.open()
    rig.tone(6000.0, 48_000)
    expect("quiet", true, loudness(rig.voice.subList(800, 7200)) < 0.02)
  }

  test("the age of a piece comes from its capture time") {
    expect("stamped", 250L, captureAgeMs(10_250_000_000, 10_000_000_000, 4800, 4800, 960, 48_000))
    expect("earlier frame", 350L, captureAgeMs(10_250_000_000, 10_000_000_000, 4800, 0, 960, 48_000))
    expect("no stamp", 200L, captureAgeMs(10_000_000_000, null, 0, 0, 4800, 48_000))
  }
}
