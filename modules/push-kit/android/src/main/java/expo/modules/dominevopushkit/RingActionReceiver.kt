package expo.modules.dominevopushkit

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Decline (incoming) and Hang up (ongoing): the two actions that open nothing. */
class RingActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val call = RingCall.fromIntent(intent) ?: return
    when (intent.action) {
      ACTION_DECLINE -> RingNotifier.decline(context, call)
      ACTION_HANG_UP -> {
        if (RingLive.hangUp(call.callId)) return
        RingTalkService.stop(context)
        RingBus.ended(call, "hangup", true)
      }
    }
  }

  companion object {
    const val ACTION_DECLINE = "expo.modules.dominevopushkit.DECLINE"
    const val ACTION_HANG_UP = "expo.modules.dominevopushkit.HANG_UP"
  }
}
