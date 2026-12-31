package expo.modules.dominevopushkit

import android.content.Context
import android.content.Intent
import android.os.Bundle
import expo.modules.dominevolivecall.EndedRings

/**
 * One doorbell ring (planning#972). Same wire shape as the iOS side:
 * `{ v: 1, op, cid, dev, nam?, hub?, exp? }`. `cid` is the hub's event id.
 */
data class RingCall(
  val callId: String,
  val deviceId: Int,
  val displayName: String?,
  val hubId: String?,
  val expiresAtMs: Long?,
  /** Which of this phone's registrations the ring's push was opened with: it may ask for the pass. */
  val hubKey: String? = null,
) {
  /** How long the phone may ring from `nowMs`; zero when the ring already expired. */
  fun ringMillis(nowMs: Long = System.currentTimeMillis()): Long {
    val expiry = expiresAtMs ?: return DEFAULT_RING_MS
    return (expiry - nowMs).coerceIn(0, MAX_RING_MS)
  }

  /** One notification per ring; the same press delivered twice replaces itself. */
  val notificationId: Int get() = RING_NOTIFICATION_BASE + (callId.hashCode() and 0xFFFF)

  fun toBundle(): Bundle = Bundle().apply {
    putString("callId", callId)
    putInt("deviceId", deviceId)
    if (hubId != null) putString("hubId", hubId)
  }

  fun putInto(intent: Intent): Intent = intent
    .putExtra(EXTRA_CALL_ID, callId)
    .putExtra(EXTRA_DEVICE_ID, deviceId)
    .putExtra(EXTRA_NAME, displayName)
    .putExtra(EXTRA_HUB_ID, hubId)
    .putExtra(EXTRA_EXPIRES, expiresAtMs ?: -1L)
    .putExtra(EXTRA_HUB_KEY, hubKey)

  companion object {
    const val VERSION = 1
    const val DEFAULT_RING_MS = 30_000L
    const val MAX_RING_MS = 60_000L
    private const val RING_NOTIFICATION_BASE = 972_000
    private const val EXTRA_CALL_ID = "ring.callId"
    private const val EXTRA_DEVICE_ID = "ring.deviceId"
    private const val EXTRA_NAME = "ring.name"
    private const val EXTRA_HUB_ID = "ring.hubId"
    private const val EXTRA_EXPIRES = "ring.expires"
    private const val EXTRA_HUB_KEY = "ring.hubKey"
    private val SAFE_ID = Regex("^[A-Za-z0-9._:-]{1,128}$")

    /** Null when the map is not a well-formed ring; the caller logs and shows nothing. */
    fun fromMap(ring: Map<String, Any?>): RingCall? {
      if ((ring["v"] as? Number)?.toInt() != VERSION) return null
      if (ring["op"] != "ring") return null
      val callId = (ring["cid"] as? String)?.takeIf { SAFE_ID.matches(it) } ?: return null
      val deviceId = (ring["dev"] as? Number)?.toInt()?.takeIf { it > 0 } ?: return null
      val name = (ring["nam"] as? String)?.trim()?.take(80)?.takeIf { it.isNotEmpty() }
      val hubId = (ring["hub"] as? String)?.takeIf { SAFE_ID.matches(it) }
      return RingCall(callId, deviceId, name, hubId, (ring["exp"] as? Number)?.toLong())
    }

    fun fromIntent(intent: Intent?): RingCall? {
      val callId = intent?.getStringExtra(EXTRA_CALL_ID) ?: return null
      val deviceId = intent.getIntExtra(EXTRA_DEVICE_ID, 0).takeIf { it > 0 } ?: return null
      val expires = intent.getLongExtra(EXTRA_EXPIRES, -1L).takeIf { it >= 0 }
      return RingCall(
        callId, deviceId, intent.getStringExtra(EXTRA_NAME), intent.getStringExtra(EXTRA_HUB_ID), expires,
        intent.getStringExtra(EXTRA_HUB_KEY),
      )
    }
  }
}

/** The rings of this process that are over: none of them rings or is answered again before its expiry. */
object RingEnds {
  val calls = EndedRings(System::currentTimeMillis)

  /** The calls this phone answered: a late cancel of their ring does not touch them. */
  val answered: MutableSet<String> = java.util.Collections.synchronizedSet(mutableSetOf<String>())
}

/** The process-wide line to JS; null while no module is alive. */
object RingBus {
  @Volatile var emit: ((event: String, body: Bundle) -> Unit)? = null

  fun answered(call: RingCall) { emit?.invoke("onRingAnswered", call.toBundle()) }

  fun ended(call: RingCall, cause: String, answered: Boolean) {
    RingEnds.calls.end(call.callId, call.expiresAtMs)
    emit?.invoke("onRingEnded", call.toBundle().apply {
      putString("cause", cause)
      putBoolean("answered", answered)
    })
  }
}

/**
 * The call the user answered, kept until JS reads it once: a ring answered
 * while the app was not running reaches JS only this way.
 */
class AnsweredRingStore(context: Context) {
  private val prefs = context.applicationContext.getSharedPreferences("dominevo-push-kit-ring", Context.MODE_PRIVATE)

  fun write(call: RingCall, nowMs: Long = System.currentTimeMillis()) {
    prefs.edit()
      .putString("cid", call.callId).putInt("dev", call.deviceId).putString("hub", call.hubId).putLong("at", nowMs)
      .apply()
  }

  fun clear() { prefs.edit().clear().apply() }

  /** Whose answer waits for JS. */
  val callId: String? get() = prefs.getString("cid", null)

  /** Reads AND removes; a stale entry (the app never opened) is none. */
  fun consume(nowMs: Long = System.currentTimeMillis()): RingCall? {
    val callId = prefs.getString("cid", null)
    val deviceId = prefs.getInt("dev", 0)
    val at = prefs.getLong("at", 0)
    val hubId = prefs.getString("hub", null)
    clear()
    if (callId == null || deviceId <= 0 || nowMs - at > TTL_MS) return null
    return RingCall(callId, deviceId, null, hubId, null)
  }

  companion object { const val TTL_MS = 60_000L }
}
