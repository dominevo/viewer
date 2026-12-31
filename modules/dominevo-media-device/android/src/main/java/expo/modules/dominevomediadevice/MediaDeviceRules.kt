package expo.modules.dominevomediadevice

import android.media.AudioDeviceInfo

/** The pure rules of the module; `AudioDeviceInfo` gives only its constants. */

data class OutputDevice(val id: Int, val type: Int, val address: String, val name: String)

data class OutputChange(val connected: Boolean, val kind: String)

/** `null` for what is not an output a person puts on or plugs in: the phone's own, telephony, virtual ones. */
fun outputKind(type: Int): String? = when (type) {
  AudioDeviceInfo.TYPE_WIRED_HEADSET,
  AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
  AudioDeviceInfo.TYPE_LINE_ANALOG,
  AudioDeviceInfo.TYPE_LINE_DIGITAL,
  AudioDeviceInfo.TYPE_USB_DEVICE,
  AudioDeviceInfo.TYPE_USB_ACCESSORY,
  AudioDeviceInfo.TYPE_USB_HEADSET -> "wired"
  AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
  AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
  AudioDeviceInfo.TYPE_BLE_HEADSET,
  AudioDeviceInfo.TYPE_BLE_SPEAKER,
  AudioDeviceInfo.TYPE_BLE_BROADCAST,
  AudioDeviceInfo.TYPE_HEARING_AID -> "bluetooth"
  AudioDeviceInfo.TYPE_HDMI,
  AudioDeviceInfo.TYPE_HDMI_ARC,
  AudioDeviceInfo.TYPE_HDMI_EARC,
  AudioDeviceInfo.TYPE_DOCK,
  AudioDeviceInfo.TYPE_AUX_LINE -> "other"
  else -> null
}

/** One headset is one output, whichever profiles the system lists it under (they share its address). */
private fun outputKey(device: OutputDevice, kind: String): String = when (kind) {
  "bluetooth" -> "bluetooth:" + device.address.ifEmpty { device.name }
  "wired" -> if (isUsb(device.type)) "wired:usb:" + device.address else "wired:jack"
  else -> "other:" + device.type
}

private fun isUsb(type: Int): Boolean = type == AudioDeviceInfo.TYPE_USB_DEVICE ||
  type == AudioDeviceInfo.TYPE_USB_ACCESSORY || type == AudioDeviceInfo.TYPE_USB_HEADSET

/**
 * What the system adds and removes, as outputs that appear and leave. It starts from what is there, so the listing the
 * system sends at registration says nothing.
 */
class OutputTracker(present: List<OutputDevice>) {
  private val outputs = HashMap<String, MutableSet<Int>>()

  init {
    added(present)
  }

  fun added(devices: List<OutputDevice>): List<OutputChange> = devices.mapNotNull { device ->
    val kind = outputKind(device.type) ?: return@mapNotNull null
    val ids = outputs.getOrPut(outputKey(device, kind)) { HashSet() }
    val fresh = ids.isEmpty()
    ids.add(device.id)
    if (fresh) OutputChange(true, kind) else null
  }

  /** Only headphones and Bluetooth are said to leave: a screen or a dock going away stops nothing. */
  fun removed(devices: List<OutputDevice>): List<OutputChange> = devices.mapNotNull { device ->
    val kind = outputKind(device.type) ?: return@mapNotNull null
    val key = outputKey(device, kind)
    val ids = outputs[key] ?: return@mapNotNull null
    if (!ids.remove(device.id) || ids.isNotEmpty()) return@mapNotNull null
    outputs.remove(key)
    if (kind == "other") null else OutputChange(false, kind)
  }
}

/** The level to put on the window; `null` for what is not a number. */
fun askedBrightness(value: Double): Float? = if (value.isNaN()) null else value.coerceIn(0.0, 1.0).toFloat()

/** The window's own level, else the system's (0..255 as the setting stores it). A negative window level follows it. */
fun shownBrightness(window: Float?, system: Int): Double =
  if (window != null && window >= 0f) window.toDouble() else (system / 255.0).coerceIn(0.0, 1.0)
