package expo.modules.dominevomediadevice

import android.media.AudioDeviceInfo
import kotlin.system.exitProcess

/**
 * The checks of `MediaDeviceRules.kt` on a plain JVM: no Gradle, no test library. `scripts/media-device-jvm/check.mjs`
 * compiles and runs them. The `AudioDeviceInfo` types are compile-time constants, so nothing of Android runs.
 */
private var failures = 0
private var checks = 0

private fun expect(name: String, expected: Any?, actual: Any?) {
  checks += 1
  if (expected == actual) return
  failures += 1
  System.err.println("FAIL $name: expected $expected, got $actual")
}

private fun device(id: Int, type: Int, address: String = "", name: String = "Pixel") = OutputDevice(id, type, address, name)

private val SPEAKER = device(1, AudioDeviceInfo.TYPE_BUILTIN_SPEAKER)
private val EARPIECE = device(2, AudioDeviceInfo.TYPE_BUILTIN_EARPIECE)
private val JACK = device(3, AudioDeviceInfo.TYPE_WIRED_HEADPHONES)
private val JACK_HEADSET = device(4, AudioDeviceInfo.TYPE_WIRED_HEADSET)
private val MUSIC = device(5, AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, "00:11:22:33:44:55", "Buds")
private val CALL = device(6, AudioDeviceInfo.TYPE_BLUETOOTH_SCO, "00:11:22:33:44:55", "Buds")
private val OTHER_BUDS = device(7, AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, "66:77:88:99:AA:BB", "Buds")
private val TV = device(8, AudioDeviceInfo.TYPE_HDMI)

private fun on(kind: String) = OutputChange(true, kind)
private fun off(kind: String) = OutputChange(false, kind)

private fun outputs() {
  expect("wired", "wired", outputKind(AudioDeviceInfo.TYPE_USB_HEADSET))
  expect("bluetooth", "bluetooth", outputKind(AudioDeviceInfo.TYPE_BLE_HEADSET))
  expect("other", "other", outputKind(AudioDeviceInfo.TYPE_HDMI))
  expect("the speaker is no output", null, outputKind(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER))
  expect("the earpiece is no output", null, outputKind(AudioDeviceInfo.TYPE_BUILTIN_EARPIECE))
  expect("an unknown type is no output", null, outputKind(AudioDeviceInfo.TYPE_TELEPHONY))

  val there = OutputTracker(listOf(SPEAKER, EARPIECE, MUSIC))
  expect("what is already there is not reported", emptyList<OutputChange>(), there.added(listOf(SPEAKER, EARPIECE, MUSIC)))
  expect("its call profile is the same output", emptyList<OutputChange>(), there.added(listOf(CALL)))
  expect("one profile leaving is not the headset leaving", emptyList<OutputChange>(), there.removed(listOf(MUSIC)))
  expect("the last profile leaving is", listOf(off("bluetooth")), there.removed(listOf(CALL)))
  expect("back again, both profiles at once, one event", listOf(on("bluetooth")), there.added(listOf(MUSIC, CALL)))
  expect("a second headset is another output", listOf(on("bluetooth")), there.added(listOf(OTHER_BUDS)))

  val bare = OutputTracker(listOf(SPEAKER))
  expect("a jack that lists twice is one output", listOf(on("wired")), bare.added(listOf(JACK, JACK_HEADSET)))
  expect("announced again, not repeated", emptyList<OutputChange>(), bare.added(listOf(JACK)))
  expect("and leaves once", listOf(off("wired")), bare.removed(listOf(JACK, JACK_HEADSET)))
  expect("leaving what was never there says nothing", emptyList<OutputChange>(), bare.removed(listOf(JACK)))
  expect("a television appears", listOf(on("other")), bare.added(listOf(TV)))
  expect("and its leaving is not said", emptyList<OutputChange>(), bare.removed(listOf(TV)))
}

private fun brightness() {
  expect("in range", 0.4f, askedBrightness(0.4))
  expect("over", 1f, askedBrightness(3.0))
  expect("under", 0f, askedBrightness(-1.0))
  expect("not a number", null, askedBrightness(Double.NaN))
  expect("the window's level", 0.25, shownBrightness(0.25f, 255))
  expect("a window that follows the system", 1.0, shownBrightness(-1f, 255))
  expect("no window", 0.0, shownBrightness(null, 0))
  expect("a system level over the usual scale", 1.0, shownBrightness(null, 4095))
}

fun main() {
  outputs()
  brightness()
  println("$checks checks, $failures failures")
  if (failures > 0) exitProcess(1)
}
