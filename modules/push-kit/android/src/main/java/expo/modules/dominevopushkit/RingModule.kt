package expo.modules.dominevopushkit

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The JS side of the ring on Android (planning#972). There is no push
 * transport in the app yet, so a ring is shown by `simulateRing` only; the
 * receiver of a real call push calls `RingNotifier.showIncoming` the same way.
 */
class RingModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("PushKitRing")

    Events("onVoipToken", "onRingAnswered", "onRingEnded", "onRingCall", "onRingTalkRefused")

    OnCreate { RingBus.emit = { event, body -> sendEvent(event, body) } }

    OnDestroy { RingBus.emit = null }

    AsyncFunction("isRingEnabled") { true }

    // Android has no call-push token: a ring rides the ordinary high-priority data message.
    AsyncFunction("voipToken") { null as String? }

    AsyncFunction("consumeAnsweredRing") {
      AnsweredRingStore(context).consume()?.toBundle()
    }

    AsyncFunction("simulateRing") { ring: Map<String, Any?> ->
      val call = RingCall.fromMap(ring) ?: return@AsyncFunction false
      RingLive.ring(context, call) ?: RingNotifier.showIncoming(context, call)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("endCall") { callId: String ->
      RingLive.hangUp(callId)
      RingTalkService.stop(context)
      RingNotifier.cancelIncoming(context, RingCall(callId, 1, null, null, null))
      RingEnds.calls.end(callId)
    }.runOnQueue(Queues.MAIN)

    // The native sound of a call (the hub's live protocol), under the names of the iPhone.
    AsyncFunction("setLiveProtocol") { word: String -> RingLive.setLiveProtocol(context, word) }
      .runOnQueue(Queues.MAIN)

    AsyncFunction("ringCallState") { callId: String -> RingLive.state(callId) }.runOnQueue(Queues.MAIN)

    AsyncFunction("setRingRoute") { callId: String, route: String -> RingLive.setRoute(callId, route) }
      .runOnQueue(Queues.MAIN)

    AsyncFunction("handRingPass") { callId: String, address: String, token: String, deviceId: Int, livesMs: Long ->
      RingLive.handPass(callId, address, token, deviceId, livesMs)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("setMuted") { callId: String, muted: Boolean -> RingLive.setMuted(callId, muted) }
      .runOnQueue(Queues.MAIN)

    AsyncFunction("canUseFullScreenIntent") { RingNotifier.canUseFullScreenIntent(context) }

    // Android 14+: the page where the user allows full-screen notifications for this app.
    AsyncFunction("openFullScreenIntentSettings") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return@AsyncFunction false
      context.startActivity(
        Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${context.packageName}"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      )
      true
    }

    // Called from the visible call screen, after RECORD_AUDIO was granted.
    AsyncFunction("startTalkService") { callId: String, deviceId: Int, name: String? ->
      RingTalkService.start(context, RingCall(callId, deviceId, name, null, null))
    }

    AsyncFunction("stopTalkService") { RingTalkService.stop(context) }
  }
}
