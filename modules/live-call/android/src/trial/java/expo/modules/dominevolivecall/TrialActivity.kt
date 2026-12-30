package expo.modules.dominevolivecall

import android.app.Activity
import android.media.AudioManager
import android.os.Bundle
import android.util.Log
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.PI
import kotlin.math.sin
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.DataChannel

/**
 * One call to the bench (`scripts/bench.mjs`) over the data channel, for the emulator. The sound is counted and the voice
 * is a tone. `hub`: the address. `control`: a call of libwebrtc with sound instead, which must show up in every count
 * that has to stay empty otherwise. One line in the log says how it went. No part of the app.
 */
class TrialActivity : Activity() {
  private val executor = Executors.newSingleThreadScheduledExecutor()
  private val http = Executors.newCachedThreadPool()
  private val began = System.nanoTime()
  private val now: Long get() = (System.nanoTime() - began) / 1_000_000
  private val line = CallLine(CAMERA)
  private val framer = VoiceFramer()
  private val times = LinkedHashMap<String, Long>()
  private val news = mutableListOf<String>()
  private var carrier: Carrier? = null
  private var hub = ""
  private var frames = 0
  private var voiceSent = 0
  private var spoken = 0
  private var isTalking = false
  private var isOver = false
  private var mostPlaying = 0
  private var mostRecording = 0
  private var modeBefore = 0

  private val audio: AudioManager get() = getSystemService(AudioManager::class.java)

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    modeBefore = audio.mode
    hub = intent.getStringExtra("hub") ?: ""
    executor.scheduleWithFixedDelay({
      mostPlaying = maxOf(mostPlaying, audio.activePlaybackConfigurations.size)
      mostRecording = maxOf(mostRecording, audio.activeRecordingConfigurations.size)
    }, 0, 50, TimeUnit.MILLISECONDS)
    if (intent.getBooleanExtra("control", false)) {
      executor.execute { control() }
      after(4000) { over() }
      return
    }
    executor.execute { connect() }
    after(300) { act(line.answer()) }
    after(1300) { act(line.setMuted(false, now)) }
    after(2800) { act(line.setMuted(true, now)) }
    after(4300) { act(line.hangUp(now)) }
  }

  private fun after(ms: Long, run: () -> Unit) {
    executor.schedule({
      try {
        run()
      } catch (error: RuntimeException) {
        news += "crash ${error.javaClass.simpleName}"
        over()
      }
    }, ms, TimeUnit.MILLISECONDS)
  }

  private fun mark(what: String) {
    if (what !in times) times[what] = now
  }

  private fun connect() {
    val peer = WebrtcChannelPeer(ChannelFactory.shared(this))
    val carrier = ChannelCarrier(peer, executor) { offer, answered ->
      executor.execute { mark("offer") }
      post("bench/channel", offer.exposed) { status, body ->
        mark("hub answered")
        answered(if (status == 200) body?.text("answer", LiveProtocol.TEXT_MAX_CHARS)?.let(::Secret) else null)
      }
    }
    this.carrier = carrier
    carrier.open { event ->
      when (event) {
        CarrierEvent.Opened -> {
          mark("carrier open")
          act(line.carrierOpened(now))
        }
        is CarrierEvent.Text -> act(line.text(event.text, now))
        is CarrierEvent.Bytes -> act(line.binary(event.bytes))
        is CarrierEvent.Ended -> {
          news += "carrier ${event.reason}"
          act(line.carrierEnded(now))
          after(500) { over() }
        }
      }
    }
  }

  private fun post(path: String, body: String, answered: (Int?, JsonFields?) -> Unit) = http.execute {
    val (status, text) = try {
      val connection = URL("$hub/$path").openConnection() as HttpURLConnection
      connection.requestMethod = "POST"
      connection.doOutput = true
      connection.outputStream.use { it.write(body.toByteArray()) }
      val status = connection.responseCode
      val stream = if (status < 400) connection.inputStream else connection.errorStream
      status to stream.use { String(it.readBytes()) }
    } catch (_: java.io.IOException) {
      null to ""
    }
    executor.execute { answered(status, (Json.parse(text)?.value as? Map<*, *>)?.let(::JsonFields)) }
  }

  private fun askTalk(session: Secret?, ask: TalkAsk) {
    // The talk plane of today takes the number of a session in the address.
    val query = session?.let { "?sid=${it.exposed}" } ?: ""
    post("addon/stream-broker/talk/$CAMERA/session$query", "") { status, body ->
      val sid = body?.text("sid", LiveProtocol.TEXT_MAX_CHARS)
      act(
        if (status == 201 && sid != null) line.sessionGranted(Secret(sid), ask, now)
        else line.sessionRefused(status, body?.text("reason", 100), ask, now),
      )
    }
  }

  private fun act(effects: List<CallEffect>) {
    for (effect in effects) {
      when (effect) {
        is CallEffect.Send -> carrier?.send(effect.message)
        is CallEffect.SendVoice -> {
          voiceSent += 1
          carrier?.send(effect.message)
        }
        is CallEffect.CloseCarrier -> carrier?.close(effect.code)
        is CallEffect.AskTalkSession -> askTalk(null, effect.ask)
        is CallEffect.RenewTalkSession -> askTalk(effect.session, effect.ask)
        is CallEffect.Config -> news += "sound ${effect.config.sampleRate}"
        is CallEffect.Sound -> {
          mark("first sound")
          frames += 1
        }
        is CallEffect.Told -> heard(effect.news)
      }
    }
    val at = line.nextMs ?: return
    after(maxOf(1, at - now)) { if ((line.nextMs ?: Long.MAX_VALUE) <= now) act(line.tick(now)) }
  }

  private fun heard(told: CallNews) {
    news += told.toString()
    if (told is CallNews.Opened) mark("opened")
    if (told !is CallNews.Talk) return
    if (told.state == TalkState.Talking) {
      mark("talking")
      isTalking = true
      speak()
    }
    if (told.state is TalkState.Ended || told.state is TalkState.Refused) isTalking = false
  }

  /** A tone in pieces of 20 ms, as a microphone gives them. */
  private fun speak() {
    if (!isTalking || isOver) return
    val tone = ShortArray(160) { (12_000 * sin(2 * PI * 600 * (spoken + it) / 8000)).toInt().toShort() }
    spoken += tone.size
    for (frame in framer.add(tone, now)) act(line.voice(frame, now, carrier?.waitingBytes ?: 0))
    after(20) { speak() }
  }

  private fun over() {
    if (isOver) return
    isOver = true
    Log.i(
      "LiveCallTrial",
      "TRIAL frames=$frames voiceSent=$voiceSent libraryStartedAudio=${ChannelFactory.shared(this).timesAsked} " +
        "playing=$mostPlaying recording=$mostRecording mode=$modeBefore->${audio.mode} times=$times news=$news",
    )
    finish()
  }

  /** Two connections of this app with sound between them, on the factory of the carrier. */
  private fun control() {
    val factory = ChannelFactory.shared(this).factory
    lateinit var a: PeerConnection
    lateinit var b: PeerConnection
    a = checkNotNull(factory.createPeerConnection(PeerConnection.RTCConfiguration(emptyList()), Loop { b.addIceCandidate(it) }))
    b = checkNotNull(factory.createPeerConnection(PeerConnection.RTCConfiguration(emptyList()), Loop { a.addIceCandidate(it) }))
    a.addTrack(factory.createAudioTrack("tone", factory.createAudioSource(MediaConstraints())))
    a.createOffer(Made { offer ->
      a.setLocalDescription(Made {}, offer)
      b.setRemoteDescription(Made {}, offer)
      b.createAnswer(Made { answer ->
        b.setLocalDescription(Made {}, answer)
        a.setRemoteDescription(Made {}, answer)
      }, MediaConstraints())
    }, MediaConstraints())
  }

  private class Made(private val made: (SessionDescription) -> Unit) : SdpObserver {
    override fun onCreateSuccess(description: SessionDescription) = made(description)
    override fun onSetSuccess() = Unit
    override fun onCreateFailure(error: String?) = Unit
    override fun onSetFailure(error: String?) = Unit
  }

  private class Loop(private val candidate: (IceCandidate) -> Unit) : PeerConnection.Observer {
    override fun onIceCandidate(found: IceCandidate) = candidate(found)
    override fun onSignalingChange(state: PeerConnection.SignalingState?) = Unit
    override fun onIceConnectionChange(state: PeerConnection.IceConnectionState?) = Unit
    override fun onIceConnectionReceivingChange(isReceiving: Boolean) = Unit
    override fun onIceGatheringChange(state: PeerConnection.IceGatheringState?) = Unit
    override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) = Unit
    override fun onAddStream(stream: MediaStream?) = Unit
    override fun onRemoveStream(stream: MediaStream?) = Unit
    override fun onDataChannel(channel: DataChannel?) = Unit
    override fun onRenegotiationNeeded() = Unit
  }

  private companion object {
    const val CAMERA = 42
  }
}
