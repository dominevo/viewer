package expo.modules.dominevopushkit

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Holds the microphone for an answered call, so talking survives the app going
 * to the background. Type `microphone`: Android 14+ lets it start only while
 * the app is visible AND already holds RECORD_AUDIO, so JS starts it from the
 * call screen, never from the ring.
 */
class RingTalkService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val call = RingCall.fromIntent(intent)
    if (call == null) {
      stopSelf()
      return START_NOT_STICKY
    }
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
    try {
      ServiceCompat.startForeground(this, NOTIFICATION_ID, RingNotifier.ongoing(this, call), type)
    } catch (error: Exception) {
      // Not visible, or no microphone permission: the service may not run. Said, not swallowed.
      Log.e(RingNotifier.TAG, "talk service refused deviceId=${call.deviceId}", error)
      RingBus.ended(call, "talk-service-refused", true)
      stopSelf()
    }
    return START_NOT_STICKY
  }

  companion object {
    private const val NOTIFICATION_ID = 972_999

    fun start(context: Context, call: RingCall) {
      ContextCompat.startForegroundService(context, call.putInto(Intent(context, RingTalkService::class.java)))
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, RingTalkService::class.java))
    }
  }
}
