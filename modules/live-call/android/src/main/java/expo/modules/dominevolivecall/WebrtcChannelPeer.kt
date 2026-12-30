package expo.modules.dominevolivecall

import android.content.Context
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicInteger
import org.webrtc.ContextUtils
import org.webrtc.DataChannel
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.audio.JavaAudioDeviceModule

/**
 * The one factory of this module: its own, so nothing of the app's calls and their audio is shared with it.
 *
 * On Android the library takes no audio device written here, and without one it makes the platform's. So this one is the
 * library's own Java device, which opens a microphone or a speaker only when a call with media starts it. With data
 * channels alone nobody does, and `timesAsked` counts whoever does.
 */
class ChannelFactory private constructor(context: Context) {
  private val asked = AtomicInteger()

  /** How often the library started to play or to record. */
  val timesAsked: Int get() = asked.get()

  internal val factory: PeerConnectionFactory

  init {
    // A second time would take away what the app set for its own calls.
    @Suppress("DEPRECATION")
    if (ContextUtils.getApplicationContext() == null) {
      PeerConnectionFactory.initialize(
        PeerConnectionFactory.InitializationOptions.builder(context.applicationContext).createInitializationOptions(),
      )
    }
    val audio = JavaAudioDeviceModule.builder(context.applicationContext)
      .setAudioRecordStateCallback(object : JavaAudioDeviceModule.AudioRecordStateCallback {
        override fun onWebRtcAudioRecordStart() = count()
        override fun onWebRtcAudioRecordStop() = Unit
      })
      .setAudioTrackStateCallback(object : JavaAudioDeviceModule.AudioTrackStateCallback {
        override fun onWebRtcAudioTrackStart() = count()
        override fun onWebRtcAudioTrackStop() = Unit
      })
      .createAudioDeviceModule()
    factory = PeerConnectionFactory.builder().setAudioDeviceModule(audio).createPeerConnectionFactory()
    // The factory holds it from here on.
    audio.release()
  }

  private fun count() {
    asked.incrementAndGet()
  }

  companion object {
    @Volatile
    private var made: ChannelFactory? = null

    fun shared(context: Context): ChannelFactory =
      made ?: synchronized(this) { made ?: ChannelFactory(context).also { made = it } }
  }
}

/** One ordered data channel without media, STUN or TURN. */
class WebrtcChannelPeer(private val factory: ChannelFactory) : ChannelPeer {
  /** The library calls back on a thread of its own. */
  @Volatile
  private var events: ((ChannelPeerEvent) -> Unit)? = null
  private var connection: PeerConnection? = null
  private var channel: DataChannel? = null

  override val waitingBytes: Long get() = channel?.bufferedAmount() ?: 0

  override fun offer(events: (ChannelPeerEvent) -> Unit, made: (Secret?) -> Unit) {
    this.events = events
    val settings = PeerConnection.RTCConfiguration(emptyList())
    settings.sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
    val connection = factory.factory.createPeerConnection(settings, ConnectionEvents()) ?: return made(null)
    this.connection = connection
    val channel = connection.createDataChannel(LiveProtocol.SUBPROTOCOL, DataChannel.Init().apply { ordered = true })
      ?: return made(null)
    this.channel = channel
    channel.registerObserver(ChannelEvents(channel))
    connection.createOffer(object : Sdp({ made(null) }) {
      override fun onCreateSuccess(offer: SessionDescription) {
        connection.setLocalDescription(object : Sdp({ made(null) }) {
          override fun onSetSuccess() = made(Secret(offer.description))
        }, offer)
      }
    }, MediaConstraints())
  }

  override fun accept(answer: Secret, taken: (Boolean) -> Unit) {
    val connection = connection ?: return taken(false)
    connection.setRemoteDescription(object : Sdp({ taken(false) }) {
      override fun onSetSuccess() = taken(true)
    }, SessionDescription(SessionDescription.Type.ANSWER, answer.exposed))
  }

  override fun send(text: String): Boolean = give(text.toByteArray(), isBinary = false)
  override fun send(bytes: ByteArray): Boolean = give(bytes, isBinary = true)

  override fun closeChannel() {
    channel?.close()
  }

  override fun close() {
    events = null
    channel?.unregisterObserver()
    channel?.dispose()
    connection?.dispose()
    channel = null
    connection = null
  }

  private fun give(bytes: ByteArray, isBinary: Boolean): Boolean =
    channel?.send(DataChannel.Buffer(ByteBuffer.wrap(bytes), isBinary)) ?: false

  private inner class ChannelEvents(private val channel: DataChannel) : DataChannel.Observer {
    override fun onBufferedAmountChange(previousAmount: Long) = Unit

    override fun onStateChange() {
      val events = events ?: return
      when (channel.state()) {
        DataChannel.State.OPEN -> events(ChannelPeerEvent.Opened)
        DataChannel.State.CLOSED -> events(ChannelPeerEvent.Ended)
        else -> Unit
      }
    }

    override fun onMessage(buffer: DataChannel.Buffer) {
      // The library's memory, and only during this call.
      val bytes = ByteArray(buffer.data.remaining()).also { buffer.data.get(it) }
      events?.invoke(if (buffer.binary) ChannelPeerEvent.Bytes(bytes) else ChannelPeerEvent.Text(String(bytes)))
    }
  }

  private inner class ConnectionEvents : PeerConnection.Observer {
    override fun onConnectionChange(newState: PeerConnection.PeerConnectionState) {
      if (newState == PeerConnection.PeerConnectionState.FAILED) events?.invoke(ChannelPeerEvent.Ended)
    }

    // A pipe has no use for the rest.
    override fun onSignalingChange(state: PeerConnection.SignalingState?) = Unit
    override fun onIceConnectionChange(state: PeerConnection.IceConnectionState?) = Unit
    override fun onIceConnectionReceivingChange(isReceiving: Boolean) = Unit
    override fun onIceGatheringChange(state: PeerConnection.IceGatheringState?) = Unit
    override fun onIceCandidate(candidate: IceCandidate?) = Unit
    override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) = Unit
    override fun onAddStream(stream: MediaStream?) = Unit
    override fun onRemoveStream(stream: MediaStream?) = Unit
    override fun onDataChannel(channel: DataChannel?) = Unit
    override fun onRenegotiationNeeded() = Unit
  }

  /** The text of an error can quote the description, so nobody gets it. */
  private abstract class Sdp(private val failed: () -> Unit) : SdpObserver {
    override fun onCreateSuccess(offer: SessionDescription) = Unit
    override fun onSetSuccess() = Unit
    override fun onCreateFailure(error: String?) = failed()
    override fun onSetFailure(error: String?) = failed()
  }
}
