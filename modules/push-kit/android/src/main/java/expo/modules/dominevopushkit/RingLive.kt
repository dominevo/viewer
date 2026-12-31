package expo.modules.dominevopushkit

import android.Manifest
import android.app.ActivityManager
import android.app.KeyguardManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat
import expo.modules.dominevolivecall.AndroidAudioDevices
import expo.modules.dominevolivecall.CallFailure
import expo.modules.dominevolivecall.CallSystem
import expo.modules.dominevolivecall.CarrierMakers
import expo.modules.dominevolivecall.ChannelFactory
import expo.modules.dominevolivecall.DoorbellCalls
import expo.modules.dominevolivecall.EngineCallAudio
import expo.modules.dominevolivecall.ExecutorCallClock
import expo.modules.dominevolivecall.ForegroundGrant
import expo.modules.dominevolivecall.ForegroundStart
import expo.modules.dominevolivecall.HostRing
import expo.modules.dominevolivecall.LiveProtocolChoice
import expo.modules.dominevolivecall.RingHost
import expo.modules.dominevolivecall.RingPlatform
import expo.modules.dominevolivecall.SystemCall
import expo.modules.dominevolivecall.SystemCallEvents
import expo.modules.dominevolivecall.WebrtcChannelPeer
import expo.modules.dominevopushkit.callpush.StoredCallLive
import java.util.concurrent.Executors

/**
 * The native sound of the doorbell calls, for the ring: it gives `RingHost` this phone's notification, call layer and
 * service. It does nothing for a ring unless the phone's live protocol was the hub's when it rang. Main thread.
 */
internal object RingLive {
  private const val PREFS = "dominevo-push-kit-live"
  private const val PROTOCOL = "protocol"

  private val main = Handler(Looper.getMainLooper())
  private var phone: Phone? = null

  private fun phone(context: Context): Phone = phone ?: Phone(context.applicationContext).also { phone = it }

  private fun choice(context: Context): LiveProtocolChoice {
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    return LiveProtocolChoice({ prefs.getString(PROTOCOL, null) }, { prefs.edit().putString(PROTOCOL, it).apply() })
  }

  fun setLiveProtocol(context: Context, word: String): Boolean = choice(context).set(word)

  fun isNative(callId: String): Boolean = phone?.host?.isNative(callId) == true

  /** `null`: not a ring with native sound, show it as before. */
  fun ring(context: Context, call: RingCall): Boolean? {
    if (!choice(context).isHub) return null
    val phone = phone(context)
    phone.rings[call.callId] = call
    val shown = phone.host.ring(HostRing(call.callId, call.deviceId, call.displayName, call.ringMillis(), call.hubKey))
    if (shown != true) phone.rings.remove(call.callId)
    return shown
  }

  /** The hub withdrew the ring. `false`: not a ring of this kind. */
  fun cancel(callId: String, isAnsweredElsewhere: Boolean): Boolean =
    phone?.host?.cancel(callId, isAnsweredElsewhere) == true

  /** The app is on screen: a call that could only listen may take the microphone now. */
  fun appVisible() {
    phone?.host?.appVisible()
  }

  /** The Answer of the notification or of the ring screen. After a restart of the process the ring is made again. */
  fun answer(context: Context, call: RingCall): Boolean {
    if (!isNative(call.callId) && ring(context, call) != true) return false
    return phone?.host?.answer(call.callId, fromScreen = true) == true
  }

  /** `false`: not a call of this kind. */
  fun hangUp(callId: String): Boolean {
    if (!isNative(callId)) return false
    phone?.host?.hangUp(callId)
    return true
  }

  fun setMuted(callId: String, muted: Boolean) {
    phone?.host?.setMuted(callId, muted)
  }

  fun setRoute(callId: String, route: String) {
    phone?.host?.setRoute(callId, route)
  }

  fun state(callId: String): Map<String, Any>? = phone?.host?.state(callId)

  fun handPass(callId: String, address: String, token: String, deviceId: Int, livesMs: Long): String? =
    phone?.host?.handPass(callId, address, token, deviceId, livesMs)

  fun serviceStarted(grant: ForegroundGrant) {
    phone?.serviceStarted(grant)
  }

  fun serviceGone() {
    phone?.host?.serviceGone()
  }

  private class Phone(private val context: Context) : RingPlatform {
    val rings = mutableMapOf<String, RingCall>()
    private val telecom by lazy { RingTelecom(context) }
    private val starting = ForegroundStart()

    val host = RingHost(this, RingEnds.calls, ::calls)

    private fun calls(system: CallSystem, mayOpenMicrophone: () -> Boolean): DoorbellCalls {
      // Every call of this process runs on this one thread.
      val executor = Executors.newSingleThreadScheduledExecutor { Thread(it, "live-call") }
      val devices = AndroidAudioDevices(mayOpenMicrophone)
      return DoorbellCalls(
        queue = ExecutorCallClock(executor, SystemClock::elapsedRealtime),
        isChosen = { choice(context).isHub },
        // The route is the system's call layer's, which `RingHost` asks.
        makeAudio = { EngineCallAudio(devices, { run -> executor.execute(run) }, route = {}) },
        carriers = CarrierMakers.system(executor) { WebrtcChannelPeer(ChannelFactory.shared(context)) },
        // Asked with the credential of the registration whose key opened the ring; without one JavaScript hands a pass.
        passes = StoredCallLive(CallPush.store(context), CallPush.sender, System::currentTimeMillis),
        send = CallPush.sender,
        system = system,
        log = { line, camera -> Log.i(RingNotifier.TAG, "ring $line deviceId=$camera") },
      )
    }

    override val mayRecord: Boolean get() =
      ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    /** Core-Telecom's own calls need Android 8. */
    override val canCarry: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
    override val isChosen: Boolean get() = choice(context).isHub

    /** A service in the foreground does not count: only a screen of the app does. */
    override val isAppVisible: Boolean get() = ActivityManager.RunningAppProcessInfo()
      .also(ActivityManager::getMyMemoryState).importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND

    override val isScreenLocked: Boolean
      get() = context.getSystemService(KeyguardManager::class.java).isKeyguardLocked

    override fun showFailure(ring: HostRing, failure: CallFailure) {
      rings[ring.callId]?.let { RingFailureNotifier.show(context, it, failure) }
    }

    override fun answeredCall(): String? = AnsweredRingStore(context).callId

    override fun forgetAnswer() = AnsweredRingStore(context).clear()

    override fun onMain(run: () -> Unit) {
      main.post(run)
    }

    override fun after(ms: Long, run: () -> Unit) {
      main.postDelayed(run, ms)
    }

    override fun showRinging(ring: HostRing): Boolean =
      rings[ring.callId]?.let { RingNotifier.showIncoming(context, it) } == true

    override fun stopRinging(ring: HostRing) {
      rings[ring.callId]?.let { RingNotifier.cancelIncoming(context, it) }
    }

    override fun addToSystem(ring: HostRing, events: SystemCallEvents): SystemCall {
      check(Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
      val name = ring.name ?: context.getString(R.string.ring_caller_fallback)
      return telecom.add(ring.camera, name, events)
    }

    override fun startForeground(ring: HostRing, withMicrophone: Boolean, done: (ForegroundGrant) -> Unit) {
      val call = rings[ring.callId] ?: return done(ForegroundGrant.REFUSED)
      starting.begin(done)
      try {
        // Allowed to record, and not asking for it: an answer with no screen of the app, which the notification says.
        RingCallService.start(context, call, withMicrophone, needsApp = !withMicrophone && mayRecord)
      } catch (error: RuntimeException) {
        // Android 12+ refuses a start from the background.
        Log.w(RingNotifier.TAG, "call service not started deviceId=${ring.camera} ${error.javaClass.simpleName}")
        serviceStarted(ForegroundGrant.REFUSED)
      }
    }

    fun serviceStarted(grant: ForegroundGrant) = starting.said(grant)

    /** A service still starting is stopped once it has said what it became. */
    override fun stopForeground() = starting.unlessStarting { RingCallService.stop(context) }

    override fun ended(ring: HostRing, cause: String, wasAnswered: Boolean) {
      val call = rings.remove(ring.callId) ?: return
      RingBus.ended(call, cause, wasAnswered)
    }

    override fun emit(event: String, body: Map<String, Any>) {
      val bundle = Bundle()
      for ((key, value) in body) {
        when (value) {
          is String -> bundle.putString(key, value)
          is Int -> bundle.putInt(key, value)
          is Boolean -> bundle.putBoolean(key, value)
        }
      }
      RingBus.emit?.invoke(event, bundle)
    }

    override fun warn(line: String, camera: Int) {
      Log.w(RingNotifier.TAG, "$line deviceId=$camera")
    }
  }
}
