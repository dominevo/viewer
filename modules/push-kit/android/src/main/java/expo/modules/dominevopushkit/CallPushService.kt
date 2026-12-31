package expo.modules.dominevopushkit

import android.os.Handler
import android.os.Looper
import android.util.Log
import com.google.firebase.messaging.RemoteMessage
import expo.modules.dominevopushkit.callpush.PushFlow
import expo.modules.dominevopushkit.callpush.PushTiming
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
    if (!CallPush.isSupported) {
      Log.w(CallPush.TAG, "call push dropped: not-supported")
      return
    }
    try {
      flow().handle(remoteMessage.data, PushTiming(remoteMessage.sentTime, remoteMessage.ttl))
    } catch (error: Exception) {
      // Its kind only: the message of a failure may hold what was being read.
      Log.w(CallPush.TAG, "call push not handled: ${error.javaClass.simpleName}")
    }
  }

  private fun flow(): PushFlow {
    val context = applicationContext
    return PushFlow(
      receive = CallPush.inbox(context)::receive,
      deliver = { action -> onMainAndWait { RingDelivery.deliver(context, action) } },
      dropped = { Log.w(CallPush.TAG, "call push dropped: $it") },
      later = { run -> onCallWork(run) },
      // A token the relay has not had yet: this is the next chance.
      giveToken = {
        val registrar = CallPush.registrar(context)
        val token = CallPush.store(context).read().fcmToken
        if (token != null && registrar.isTokenPending()) registrar.applyToken(token)
      },
    )
  }

  /** The registrar waits for the relay: never on the thread that takes the messages. */
  private fun onCallWork(run: () -> Unit) {
    CallPush.work.execute {
      try {
        run()
      } catch (error: Exception) {
        Log.w(CallPush.TAG, "token not applied: ${error.javaClass.simpleName}")
      }
    }
  }

  override fun onNewToken(token: String) {
    super.onNewToken(token)
    if (!CallPush.isSupported) return
    val context = applicationContext
    onCallWork { CallPush.registrar(context).applyToken(token) }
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
