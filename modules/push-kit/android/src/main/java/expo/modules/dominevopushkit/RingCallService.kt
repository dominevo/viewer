package expo.modules.dominevopushkit

import android.annotation.SuppressLint
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import expo.modules.dominevolivecall.ForegroundGrant
import expo.modules.dominevolivecall.ServiceGeneration
import expo.modules.dominevolivecall.serviceTypes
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
    val needsApp = intent.getBooleanExtra(EXTRA_NEEDS_APP, false)
    val grant = startTyped(mayRecord) { withMicrophone ->
      ServiceCompat.startForeground(this, NOTIFICATION_ID, RingNotifier.ongoing(this, call, needsApp), types(withMicrophone))
    }
    if (grant == ForegroundGrant.REFUSED) stopSelf()
    RingLive.serviceStarted(grant)
    return START_NOT_STICKY
  }

  // The constants are inlined by the compiler; `serviceTypes` takes them only where the version knows them.
  @SuppressLint("InlinedApi")
  private fun types(withMicrophone: Boolean): Int = serviceTypes(
    Build.VERSION.SDK_INT, withMicrophone,
    ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE,
  )

  /** Not when this side stopped it: the calls it held are over already. */
  override fun onDestroy() {
    if (generations.isGone(generation)) RingLive.serviceGone()
    super.onDestroy()
  }

  companion object {
    private const val NOTIFICATION_ID = 972_998
    private const val EXTRA_GENERATION = "ring.generation"
    private const val EXTRA_MICROPHONE = "ring.microphone"
    private const val EXTRA_NEEDS_APP = "ring.needsApp"
    private val generations = ServiceGeneration()

    fun start(context: Context, call: RingCall, mayRecord: Boolean, needsApp: Boolean) {
      val intent = call.putInto(Intent(context, RingCallService::class.java))
        .putExtra(EXTRA_GENERATION, generations.start())
        .putExtra(EXTRA_MICROPHONE, mayRecord)
        .putExtra(EXTRA_NEEDS_APP, needsApp)
      ContextCompat.startForegroundService(context, intent)
    }

    fun stop(context: Context) {
      generations.stop()
      context.stopService(Intent(context, RingCallService::class.java))
    }
  }
}
