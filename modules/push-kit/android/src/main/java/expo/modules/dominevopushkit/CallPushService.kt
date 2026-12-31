package expo.modules.dominevopushkit

import android.os.Handler
import android.os.Looper
import android.util.Log
import com.google.firebase.messaging.RemoteMessage
import expo.modules.dominevopushkit.callpush.InboxAction
import expo.modules.notifications.service.ExpoFirebaseMessagingService
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * The app's one Firebase message service. A ring (`data.t == "ring"`) is taken here; everything else goes on to the
 * app's ordinary notifications, whose service this extends.
 */
class CallPushService : ExpoFirebaseMessagingService() {
  override fun onCreate() {
    super.onCreate()
    CallFirebase.start(this)
  }

  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    if (remoteMessage.data["t"] != "ring") return super.onMessageReceived(remoteMessage)
    if (!CallPush.isSupported) return
    try {
      ring(remoteMessage.data)
    } catch (error: Exception) {
      // Its kind only: the message of a failure may hold what was being read.
      Log.w(CallPush.TAG, "call push not handled: ${error.javaClass.simpleName}")
    }
  }

  private fun ring(data: Map<String, String>) {
    val action = CallPush.inbox(this).receive(data)
    if (action is InboxAction.Drop) Log.w(CallPush.TAG, "call push dropped: ${action.why}")
    else onMainAndWait { RingDelivery.deliver(applicationContext, action) }
    // A token the relay has not had yet: this is the next chance.
    val registrar = CallPush.registrar(this)
    val token = CallPush.store(this).read().fcmToken
    if (token != null && registrar.isTokenPending()) registrar.applyToken(token)
  }

  override fun onNewToken(token: String) {
    super.onNewToken(token)
    if (!CallPush.isSupported) return
    try {
      CallPush.registrar(this).applyToken(token)
    } catch (error: Exception) {
      Log.w(CallPush.TAG, "new token not applied: ${error.javaClass.simpleName}")
    }
  }

  /** The system holds the phone awake only until the message is handled: the ring is up before this returns. */
  private fun onMainAndWait(run: () -> Unit) {
    val done = CountDownLatch(1)
    Handler(Looper.getMainLooper()).post {
      try {
        run()
      } finally {
        done.countDown()
      }
    }
    done.await(MAIN_WAIT_SECONDS, TimeUnit.SECONDS)
  }

  private companion object {
    const val MAIN_WAIT_SECONDS = 5L
  }
}
