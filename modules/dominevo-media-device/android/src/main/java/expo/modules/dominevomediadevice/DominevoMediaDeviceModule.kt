package expo.modules.dominevomediadevice

import android.app.Activity
import android.content.Context
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.WindowManager
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val EVENT = "onOutputChange"

/**
 * The window's brightness and the audio outputs that appear or go away (planning#1762). No permission: it reads the
 * system's level, writes only its own window, and only lists the outputs.
 */
class DominevoMediaDeviceModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var active = true
  private var callback: AudioDeviceCallback? = null

  override fun definition() = ModuleDefinition {
    Name("DominevoMediaDevice")

    Events(EVENT)

    OnActivityEntersForeground { active = true }
    OnActivityEntersBackground { active = false }

    OnStartObserving(EVENT) { main.post { startObserving() } }
    OnStopObserving(EVENT) { main.post { stopObserving() } }
    OnDestroy {
      main.post {
        stopObserving()
        applyBrightness(appContext.currentActivity, WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE)
      }
    }

    AsyncFunction("getBrightness") {
      val context = appContext.reactContext ?: throw CodedException("The app is not ready")
      val system = Settings.System.getInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 0)
      shownBrightness(appContext.currentActivity?.window?.attributes?.screenBrightness, system)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("setBrightness") { value: Double ->
      val level = askedBrightness(value) ?: throw CodedException("The brightness must be a number")
      if (active) applyBrightness(appContext.currentActivity, level)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("restoreBrightness") {
      applyBrightness(appContext.currentActivity, WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE)
    }.runOnQueue(Queues.MAIN)
  }

  /** No activity, nothing to write: its window took the level with it. */
  private fun applyBrightness(activity: Activity?, level: Float) {
    val window = activity?.window ?: return
    val attributes = window.attributes
    attributes.screenBrightness = level
    window.attributes = attributes
  }

  private fun audio(): AudioManager? = appContext.reactContext?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

  /** Main thread. */
  private fun startObserving() {
    stopObserving()
    val manager = audio() ?: return
    val tracker = OutputTracker(manager.getDevices(AudioManager.GET_DEVICES_OUTPUTS).map(::described))
    val observer = object : AudioDeviceCallback() {
      override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>) =
        send(tracker.added(addedDevices.filter { it.isSink }.map(::described)))

      override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>) =
        send(tracker.removed(removedDevices.filter { it.isSink }.map(::described)))
    }
    manager.registerAudioDeviceCallback(observer, main)
    callback = observer
  }

  /** Main thread. */
  private fun stopObserving() {
    callback?.let { audio()?.unregisterAudioDeviceCallback(it) }
    callback = null
  }

  private fun described(device: AudioDeviceInfo) = OutputDevice(
    device.id,
    device.type,
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) device.address else "",
    device.productName?.toString().orEmpty(),
  )

  private fun send(changes: List<OutputChange>) {
    for (change in changes) sendEvent(EVENT, mapOf("connected" to change.connected, "kind" to change.kind))
  }
}
