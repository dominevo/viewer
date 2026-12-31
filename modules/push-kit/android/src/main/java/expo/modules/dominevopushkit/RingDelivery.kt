package expo.modules.dominevopushkit

import android.content.Context
import android.util.Log
import expo.modules.dominevopushkit.callpush.CancelRule
import expo.modules.dominevopushkit.callpush.InboxAction

/** A pushed ring or cancel, into the one ring path of the phone. Main thread. */
internal object RingDelivery {
  fun deliver(context: Context, action: InboxAction) {
    when (action) {
      is InboxAction.Ring -> {
        val ring = action.ring
        val call = RingCall(
          ring.callId, ring.deviceId, ring.name, ring.hubId, ring.expiresAtMs, action.hubKey,
        )
        val shown = RingLive.ring(context, call) ?: RingNotifier.showIncoming(context, call)
        if (!shown) Log.w(CallPush.TAG, "the ring was not shown deviceId=${call.deviceId}")
      }
      is InboxAction.Cancel -> cancel(context, action)
      is InboxAction.Drop -> Unit
    }
  }

  /** A cancel ends a ring. A call this phone answered stays. */
  private fun cancel(context: Context, action: InboxAction.Cancel) {
    if (RingLive.cancel(action.callId, action.isAnsweredElsewhere)) return
    if (!CancelRule.endsRing(RingEnds.answered.contains(action.callId), RingEnds.calls.isEnded(action.callId))) return
    val call = RingCall(action.callId, action.deviceId, null, null, null)
    RingNotifier.cancelIncoming(context, call)
    RingBus.ended(call, "remote", false)
  }
}
