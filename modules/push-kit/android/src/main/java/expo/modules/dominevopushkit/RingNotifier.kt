package expo.modules.dominevopushkit

import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import expo.modules.dominevolivecall.forgetsAnswerOnCancelledUnlock

/**
 * The incoming ring as a call-style notification: Answer / Decline, the
 * ringtone, and a full-screen intent so a locked phone lights up with the ring
 * screen. Where the full-screen intent is not allowed (Android 14+, unless the
 * user granted it) the same notification is a heads-up banner.
 */
object RingNotifier {
  const val TAG = "PushKitRing"
  const val RING_CHANNEL = "dominevo-ring"
  const val TALK_CHANNEL = "dominevo-ring-talk"

  fun canUseFullScreenIntent(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return true
    return context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()
  }

  private fun ensureChannels(context: Context) {
    val manager = context.getSystemService(NotificationManager::class.java)
    val ring = NotificationChannel(
      RING_CHANNEL, context.getString(R.string.ring_channel_name), NotificationManager.IMPORTANCE_HIGH,
    ).apply {
      description = context.getString(R.string.ring_channel_description)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      enableVibration(true)
      setSound(
        RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build(),
      )
    }
    val talk = NotificationChannel(
      TALK_CHANNEL, context.getString(R.string.ring_talk_channel_name), NotificationManager.IMPORTANCE_LOW,
    )
    manager.createNotificationChannels(listOf(ring, talk))
  }

  private fun caller(context: Context, call: RingCall): Person =
    Person.Builder().setName(call.displayName ?: context.getString(R.string.ring_caller_fallback)).setImportant(true).build()

  private const val IMMUTABLE = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT

  private fun activityIntent(context: Context, call: RingCall, action: String): PendingIntent =
    PendingIntent.getActivity(
      context, call.notificationId + action.hashCode(),
      call.putInto(Intent(context, RingActivity::class.java).setAction(action))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION),
      IMMUTABLE,
    )

  private fun receiverIntent(context: Context, call: RingCall, action: String): PendingIntent =
    PendingIntent.getBroadcast(
      context, call.notificationId + action.hashCode(),
      call.putInto(Intent(context, RingActionReceiver::class.java).setAction(action)), IMMUTABLE,
    )

  /** False when nothing was shown (expired, or notifications are off): the caller reports it. */
  fun showIncoming(context: Context, call: RingCall): Boolean {
    if (RingEnds.calls.isEnded(call.callId)) {
      Log.w(TAG, "the ring is over already; not shown deviceId=${call.deviceId}")
      return false
    }
    val ringMs = call.ringMillis()
    if (ringMs <= 0) {
      Log.w(TAG, "ring arrived after its expiry; not shown deviceId=${call.deviceId}")
      return false
    }
    if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
      Log.w(TAG, "notifications are off; the ring is not shown deviceId=${call.deviceId}")
      return false
    }
    ensureChannels(context)
    val fullScreen = activityIntent(context, call, RingActivity.ACTION_RING)
    val notification = NotificationCompat.Builder(context, RING_CHANNEL)
      .setSmallIcon(context.applicationInfo.icon)
      .setContentText(context.getString(R.string.ring_incoming_text))
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setAutoCancel(false)
      // The system removes it when the ring is over; nobody has to be alive to do it.
      .setTimeoutAfter(ringMs)
      .setContentIntent(fullScreen)
      .setFullScreenIntent(fullScreen, true)
      .setStyle(
        NotificationCompat.CallStyle.forIncomingCall(
          caller(context, call),
          receiverIntent(context, call, RingActionReceiver.ACTION_DECLINE),
          // An activity, not a receiver: a notification action may not start an activity through a trampoline.
          activityIntent(context, call, RingActivity.ACTION_ANSWER),
        ),
      )
      .addPerson(caller(context, call))
      .build()
    // Keep ringing until answered, declined or timed out.
    notification.flags = notification.flags or Notification.FLAG_INSISTENT
    return try {
      NotificationManagerCompat.from(context).notify(call.notificationId, notification)
      Log.i(TAG, "ringing deviceId=${call.deviceId} fullScreen=${canUseFullScreenIntent(context)} ms=$ringMs")
      true
    } catch (error: SecurityException) {
      Log.e(TAG, "the ring could not be posted deviceId=${call.deviceId}", error)
      false
    }
  }

  fun cancelIncoming(context: Context, call: RingCall) {
    NotificationManagerCompat.from(context).cancel(call.notificationId)
  }

  /** The notification the talk service and the call service run under. */
  fun ongoing(context: Context, call: RingCall, listensOnly: Boolean = false): Notification {
    ensureChannels(context)
    val open = context.packageManager.getLaunchIntentForPackage(context.packageName)
    val builder = NotificationCompat.Builder(context, TALK_CHANNEL)
      .setSmallIcon(context.applicationInfo.icon)
      .setContentText(context.getString(if (listensOnly) R.string.ring_listen_only_text else R.string.ring_ongoing_text))
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setOngoing(true)
      .setStyle(
        NotificationCompat.CallStyle.forOngoingCall(
          caller(context, call), receiverIntent(context, call, RingActionReceiver.ACTION_HANG_UP),
        ),
      )
    if (open != null) builder.setContentIntent(PendingIntent.getActivity(context, 0, open, IMMUTABLE))
    return builder.build()
  }

  /** Answer: remember it for JS, stop the ring, bring the app up over the keyguard. */
  fun answer(activity: android.app.Activity, call: RingCall) {
    if (RingEnds.calls.isEnded(call.callId)) {
      Log.w(TAG, "the ring is over already; not answered deviceId=${call.deviceId}")
      cancelIncoming(activity, call)
      activity.finish()
      return
    }
    // With native sound the call is heard and talked at once; the unlock below is for the picture only.
    RingEnds.answered.add(call.callId)
    val isNative = RingLive.answer(activity, call)
    AnsweredRingStore(activity).write(call)
    cancelIncoming(activity, call)
    RingBus.answered(call)
    Log.i(TAG, "answered deviceId=${call.deviceId}")
    val launch = activity.packageManager.getLaunchIntentForPackage(activity.packageName)
      ?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
    val start = { if (launch != null) activity.startActivity(launch); activity.finish() }
    val keyguard = activity.getSystemService(KeyguardManager::class.java)
    if (keyguard.isKeyguardLocked) {
      // Live video and the microphone stay behind the lock: the user unlocks, then the app opens.
      keyguard.requestDismissKeyguard(activity, object : KeyguardManager.KeyguardDismissCallback() {
        override fun onDismissSucceeded() = start()
        override fun onDismissCancelled() {
          if (forgetsAnswerOnCancelledUnlock(isNative)) {
            AnsweredRingStore(activity).clear()
            RingBus.ended(call, "unlock-cancelled", false)
          }
          activity.finish()
        }
      })
    } else {
      start()
    }
  }

  fun decline(context: Context, call: RingCall) {
    cancelIncoming(context, call)
    if (!RingLive.hangUp(call.callId) && !RingEnds.calls.isEnded(call.callId)) RingBus.ended(call, "declined", false)
    Log.i(TAG, "declined deviceId=${call.deviceId}")
  }
}
