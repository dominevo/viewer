package expo.modules.dominevopushkit

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import expo.modules.dominevolivecall.CallFailure
import expo.modules.dominevopushkit.callpush.FailureNoticeRule

/**
 * The one ordinary notification of an answered call that failed (planning#1756): the camera's name, one sentence, and a
 * tap that opens the camera's live view through the app's normal route. It takes the place of the ring's.
 */
internal object RingFailureNotifier {
  private const val CHANNEL = "dominevo-ring-failed"
  private const val TAG_OF_ALL = "ring-failed"
  private const val PREFS = "dominevo-push-kit-live"
  private const val ON_SCREEN = "onScreenHub"
  /** The app's URL schemes, production and development. */
  private val SCHEMES = listOf("dominevo", "dominevo.dev")

  /** The hub the app shows with somebody signed in to it; `null`: nobody. What was said of another is taken back. */
  fun setOnScreen(context: Context, hubKey: String?) {
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    if (prefs.getString(ON_SCREEN, null) == hubKey) return
    prefs.edit().putString(ON_SCREEN, hubKey).apply()
    val manager = context.getSystemService(NotificationManager::class.java)
    for (shown in manager.activeNotifications.filter { it.tag == TAG_OF_ALL }) manager.cancel(shown.tag, shown.id)
  }

  /** Nothing is posted and nothing asked when the phone may not show it. */
  fun show(context: Context, call: RingCall, failure: CallFailure) {
    val onScreen = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(ON_SCREEN, null)
    if (!FailureNoticeRule.mayShow(call.hubKey, onScreen, CallPush.marks(context)::isMuted)) {
      Log.i(RingNotifier.TAG, "failed call not said, not the hub on screen deviceId=${call.deviceId}")
      return
    }
    val notifications = NotificationManagerCompat.from(context)
    if (!notifications.areNotificationsEnabled()) {
      Log.i(RingNotifier.TAG, "failed call not said, notifications are off deviceId=${call.deviceId}")
      return
    }
    context.getSystemService(NotificationManager::class.java).createNotificationChannel(
      NotificationChannel(
        CHANNEL, context.getString(R.string.ring_failed_channel_name), NotificationManager.IMPORTANCE_DEFAULT,
      ),
    )
    val text = if (failure == CallFailure.LOST) R.string.ring_failed_lost else R.string.ring_failed_connect
    val builder = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(context.applicationInfo.icon)
      .setContentTitle(call.displayName ?: context.getString(R.string.ring_caller_fallback))
      .setContentText(context.getString(text))
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setAutoCancel(true)
    openCamera(context, call)?.let(builder::setContentIntent)
    try {
      notifications.notify(TAG_OF_ALL, call.notificationId, builder.build())
    } catch (error: SecurityException) {
      Log.w(RingNotifier.TAG, "failed call not said deviceId=${call.deviceId} ${error.javaClass.simpleName}")
    }
  }

  /** The link the app already routes; it opens behind the lock, as any app screen. */
  private fun openCamera(context: Context, call: RingCall): PendingIntent? {
    val intent = SCHEMES.asSequence()
      .map { Intent(Intent.ACTION_VIEW, Uri.parse("$it://camera/${call.deviceId}")).setPackage(context.packageName) }
      .firstOrNull { it.resolveActivity(context.packageManager) != null }
      ?: context.packageManager.getLaunchIntentForPackage(context.packageName)
      ?: return null
    return PendingIntent.getActivity(
      context, call.notificationId, intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
  }
}
