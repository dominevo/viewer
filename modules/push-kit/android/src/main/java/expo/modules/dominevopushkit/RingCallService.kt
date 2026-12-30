package expo.modules.dominevopushkit

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import expo.modules.dominevolivecall.ForegroundGrant
import expo.modules.dominevolivecall.startTyped

/**
 * Owns an answered call with native sound, so it lives while the screen is locked and the app is swiped away. Types
 * `phoneCall` and `microphone`; without the second the call only listens.
 */
class RingCallService : Service() {
  private var generation = 0

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val call = RingCall.fromIntent(intent)
    if (intent == null || call == null) {
      stopSelf()
      return START_NOT_STICKY
    }
    generation = intent.getIntExtra(EXTRA_GENERATION, 0)
    val mayRecord = intent.getBooleanExtra(EXTRA_MICROPHONE, false)
    val grant = startTyped(mayRecord) { withMicrophone ->
      ServiceCompat.startForeground(this, NOTIFICATION_ID, RingNotifier.ongoing(this, call), types(withMicrophone))
    }
    if (grant == ForegroundGrant.REFUSED) stopSelf()
    RingLive.serviceStarted(grant)
    return START_NOT_STICKY
  }

  private fun types(withMicrophone: Boolean): Int {
    var types = 0
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) types = ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL
    if (withMicrophone && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
    }
    return types
  }

  /** Not when this side stopped it: the calls it held are over already. */
  override fun onDestroy() {
    if (generation > stopped) RingLive.serviceGone()
    super.onDestroy()
  }

  companion object {
    private const val NOTIFICATION_ID = 972_998
    private const val EXTRA_GENERATION = "ring.generation"
    private const val EXTRA_MICROPHONE = "ring.microphone"
    private var started = 0
    private var stopped = 0

    fun start(context: Context, call: RingCall, mayRecord: Boolean) {
      started += 1
      val intent = call.putInto(Intent(context, RingCallService::class.java))
        .putExtra(EXTRA_GENERATION, started)
        .putExtra(EXTRA_MICROPHONE, mayRecord)
      ContextCompat.startForegroundService(context, intent)
    }

    fun stop(context: Context) {
      stopped = started
      context.stopService(Intent(context, RingCallService::class.java))
    }
  }
}
