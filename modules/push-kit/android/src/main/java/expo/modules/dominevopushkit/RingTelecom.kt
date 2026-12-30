package expo.modules.dominevopushkit

import android.content.Context
import android.net.Uri
import android.os.Build
import android.telecom.DisconnectCause
import android.util.Log
import androidx.annotation.RequiresApi
import androidx.core.telecom.CallAttributesCompat
import androidx.core.telecom.CallControlResult
import androidx.core.telecom.CallControlScope
import androidx.core.telecom.CallEndpointCompat
import androidx.core.telecom.CallsManager
import expo.modules.dominevolivecall.Endpoint
import expo.modules.dominevolivecall.HostEnd
import expo.modules.dominevolivecall.SystemAnswer
import expo.modules.dominevolivecall.SystemCall
import expo.modules.dominevolivecall.SystemCallEvents
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/** The system's call layer (Core-Telecom) for self-managed calls: routes, mute, focus and other calls. */
@RequiresApi(Build.VERSION_CODES.O)
internal class RingTelecom(context: Context) {
  private val manager by lazy {
    CallsManager(context).apply { registerAppWithTelecom(CallsManager.CAPABILITY_BASELINE) }
  }
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

  fun add(camera: Int, name: String, events: SystemCallEvents): SystemCall = Call(camera, events).also {
    it.add(name)
  }

  private inner class Call(private val camera: Int, private val events: SystemCallEvents) : SystemCall {
    private val control = CompletableDeferred<CallControlScope>()
    private val answering = SystemAnswer()

    fun add(name: String) {
      scope.launch {
        try {
          manager.addCall(
            CallAttributesCompat(
              name, Uri.fromParts("dominevo-doorbell", camera.toString(), null),
              CallAttributesCompat.DIRECTION_INCOMING, CallAttributesCompat.CALL_TYPE_AUDIO_CALL,
              CallAttributesCompat.SUPPORTS_SET_INACTIVE,
            ),
            onAnswer = {
              answering.isBySystem = true
              events.onAnswer()
            },
            onDisconnect = { events.onDisconnect() },
            onSetActive = {},
            onSetInactive = { events.onInactive() },
          ) {
            control.complete(this)
            watch()
          }
        } catch (error: CancellationException) {
          throw error
        } catch (error: Exception) {
          Log.w(RingNotifier.TAG, "system call refused deviceId=$camera ${error.javaClass.simpleName}")
          control.cancel()
          events.onFailed()
        }
      }
    }

    private fun CallControlScope.watch() {
      launch { isMuted.collect { events.onMuted(it) } }
      launch {
        currentCallEndpoint.combine(availableEndpoints) { current, available -> current to available }
          .collect { (current, available) -> events.onEndpoints(kind(current), available.mapNotNull(::kind)) }
      }
    }

    override fun answer(done: (Boolean) -> Unit) = answering.answer(done, ::tell)

    private fun tell(done: (Boolean) -> Unit) {
      scope.launch {
        val result = try {
          withTimeoutOrNull(ANSWER_MAX_MS) { control.await().answer(CallAttributesCompat.CALL_TYPE_AUDIO_CALL) }
        } catch (_: CancellationException) {
          null
        }
        done(result is CallControlResult.Success)
      }
    }

    override fun disconnect(how: HostEnd) {
      val code = when (how) {
        HostEnd.LOCAL -> DisconnectCause.LOCAL
        HostEnd.REMOTE -> DisconnectCause.REMOTE
        HostEnd.REJECTED -> DisconnectCause.REJECTED
        HostEnd.MISSED -> DisconnectCause.MISSED
      }
      scope.launch { control.await().disconnect(DisconnectCause(code)) }
    }

    override fun route(endpoint: Endpoint) {
      scope.launch {
        val call = control.await()
        val wanted = call.availableEndpoints.first().firstOrNull { kind(it) == endpoint } ?: return@launch
        call.requestEndpointChange(wanted)
      }
    }
  }

  private fun kind(endpoint: CallEndpointCompat): Endpoint? = when (endpoint.type) {
    CallEndpointCompat.TYPE_EARPIECE -> Endpoint.EARPIECE
    CallEndpointCompat.TYPE_SPEAKER -> Endpoint.SPEAKER
    CallEndpointCompat.TYPE_WIRED_HEADSET -> Endpoint.WIRED
    CallEndpointCompat.TYPE_BLUETOOTH -> Endpoint.BLUETOOTH
    else -> null
  }

  private companion object {
    const val ANSWER_MAX_MS = 3000L
  }
}
