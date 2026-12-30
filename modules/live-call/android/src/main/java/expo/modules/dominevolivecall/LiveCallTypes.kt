package expo.modules.dominevolivecall

import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

sealed interface LiveCallState {
  /** No line to the hub yet, or none any more while it still rings. */
  data object Preparing : LiveCallState
  data object Ringing : LiveCallState
  data object Connecting : LiveCallState
  data object Live : LiveCallState
  data object Reconnecting : LiveCallState
  data class Ended(val end: LiveCallEnd) : LiveCallState

  val word: String
    get() = when (this) {
      is Preparing -> "preparing"
      is Ringing -> "ringing"
      is Connecting -> "connecting"
      is Live -> "live"
      is Reconnecting -> "reconnecting"
      is Ended -> "ended"
    }
}

/** What there is to hear of the camera. A call is on once its line is open, whatever there is to hear. */
enum class CameraSound(val word: String) {
  /** The line is not open yet, or is being opened again. */
  PENDING("pending"),
  /** A sleeping camera is coming up. */
  WAKING("waking"),
  /** The camera gives no sound: the person listens to nothing and can still talk. */
  SILENT("silent"),
  ON("on"),
}

/** Why a call is over. The first cause wins. */
sealed interface LiveCallEnd {
  data object HungUp : LiveCallEnd
  /** The hub or the other side of the ring took the call back. */
  data object Cancelled : LiveCallEnd
  /** The system gave no audio, or the engine did not start. */
  data object AudioUnavailable : LiveCallEnd
  /** The line to the camera did not open in time after the answer. */
  data object Failed : LiveCallEnd
  data object ConnectionLost : LiveCallEnd
  data object TooLong : LiveCallEnd
  /** The system took the audio and did not give it back, or another call took the phone. */
  data object Interrupted : LiveCallEnd
  /** The hub's own word: too old, goodbye, refused or ended. */
  data class Hub(val end: CallEnd) : LiveCallEnd

  /** As the app's JavaScript hears it, the same on both phones. */
  val word: String
    get() = when (this) {
      HungUp -> "hung-up"
      Cancelled -> "cancelled"
      AudioUnavailable -> "no-audio"
      Failed -> "failed"
      ConnectionLost -> "connection-lost"
      TooLong -> "too-long"
      Interrupted -> "interrupted"
      is Hub -> when (end) {
        CallEnd.HubTooOld -> "hub-too-old"
        is CallEnd.Goodbye -> "hub-goodbye"
        is CallEnd.Refused -> "hub-refused"
        else -> "hub-ended"
      }
    }
}

data class LiveCallStatus(
  val state: LiveCallState,
  val isMuted: Boolean = true,
  val route: CallRoute = CallRoute.AUTOMATIC,
  val isMicrophoneDenied: Boolean = false,
  /** The hub knows this phone on the line that is on. */
  val isConnected: Boolean = false,
  val sound: CameraSound = CameraSound.PENDING,
  /** The system feeds silence: what the person says is not heard. */
  val isMicrophoneSilenced: Boolean = false,
  /** No way to the hub got through: every one failed, or none did for the time a line has to open. */
  val isHubOutOfReach: Boolean = false,
)

sealed interface LiveCallNews {
  /** Something of the status changed. */
  data class Status(val status: LiveCallStatus) : LiveCallNews
  /** The hub does not give the talk. Said once for each time it is asked. */
  data class TalkRefused(val reason: TalkRefusal) : LiveCallNews
}

/** The answer to the request for a talk session. */
sealed interface TalkReply {
  data class Granted(val session: Secret) : TalkReply
  /** `status`: of the HTTP answer, `null` when there was none. `reason`: the word in its body. */
  data class Refused(val status: Int?, val reason: String?) : TalkReply
}

/**
 * One hub and the person's way into it. The login stays with whoever makes these functions; they may answer on any
 * thread.
 */
class HubAccess(
  val address: String,
  /** A fresh one-shot ticket, for an https address. */
  val ticket: (answered: (Secret?) -> Unit) -> Unit,
  /** The offer of a data channel to the hub's answer, for an http address. */
  val channel: AskHub,
  val talkSession: (camera: Int, renew: Secret?, answered: (TalkReply) -> Unit) -> Unit,
)

/** How a carrier is made, so that a test has its own. */
class CarrierMakers(
  val socket: (address: String, ticket: Secret) -> Carrier?,
  val channel: (ask: AskHub) -> Carrier?,
) {
  companion object {
    /** `executor`: the call's own, of one thread. `peer`: a data channel of the WebRTC stack, `null` when there is none. */
    fun system(executor: ScheduledExecutorService, peer: () -> ChannelPeer?): CarrierMakers = CarrierMakers(
      socket = { address, ticket -> SocketCarrier.to(address, ticket, executor) },
      channel = { ask -> peer()?.let { ChannelCarrier(it, executor, ask) } },
    )
  }
}

/** The time and the one thread of a call. */
interface CallClock {
  /** Milliseconds that go on while the phone sleeps. */
  val now: Long
  fun after(ms: Long, run: () -> Unit)
  /** On the call's thread, from any thread. */
  fun soon(run: () -> Unit)
}

/** `monotonicMs`: on Android `SystemClock.elapsedRealtime`, which counts the time of a sleep. */
class ExecutorCallClock(
  private val executor: ScheduledExecutorService,
  private val monotonicMs: () -> Long,
) : CallClock {
  override val now: Long get() = monotonicMs()

  override fun after(ms: Long, run: () -> Unit) {
    executor.schedule(run, ms, TimeUnit.MILLISECONDS)
  }

  override fun soon(run: () -> Unit) = executor.execute(run)
}
