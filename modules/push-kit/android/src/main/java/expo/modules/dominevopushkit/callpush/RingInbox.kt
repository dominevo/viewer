package expo.modules.dominevopushkit.callpush

import expo.modules.dominevolivecall.Json

/** The ring as the hub sealed it: `{ v, op, cid, dev, nam?, hub?, exp?, rsn? }` under `ring`. */
data class SealedRing(
  val callId: String,
  val deviceId: Int,
  val name: String?,
  val hubId: String?,
  val expiresAtMs: Long?,
)

/** What a ring push asks of the phone. `Drop.why` carries nothing of the message. */
sealed class InboxAction {
  data class Ring(val ring: SealedRing, val hubKey: String) : InboxAction()
  data class Cancel(val callId: String, val deviceId: Int, val isAnsweredElsewhere: Boolean) : InboxAction()
  data class Drop(val why: String) : InboxAction()
}

/**
 * Opens a data message `{ t: "ring", e, n, f }` with the key of the hub that sent it, and says what is to be done with
 * it. Only a hub this phone is registered with rings. A call id is rung once, and one cancelled before its ring came is
 * not rung: both are remembered until the ring's expiry, over a restart of the process.
 */
class RingInbox(
  private val store: CallPushStore,
  private val marks: SilenceMarks,
  private val memory: Vault,
  private val now: () -> Long,
) {
  private companion object {
    const val VERSION = 1.0
    /** A cancel is remembered at least this long, however late it came. */
    const val CANCEL_KEPT_MS = 60_000L
    const val REMEMBERED_MAX = 64
    const val NAME_MAX = 80
    val SAFE_ID = Regex("^[A-Za-z0-9._:-]{1,128}$")
  }

  /** The expiry of the answer is by this phone's clock (`RingClock`). */
  @Synchronized
  fun receive(data: Map<String, String>, timing: PushTiming = PushTiming()): InboxAction {
    val sealed = data["e"]?.takeIf { it.isNotEmpty() } ?: return InboxAction.Drop("malformed")
    val hubs = store.read().hubs.values.filter { it.active != null }
    if (hubs.isEmpty()) return InboxAction.Drop("no-registration")
    // `f` names the key the hub sealed for; the others are tried after it.
    val (opened, hubKey) = hubs.sortedByDescending { it.sealing.fingerprint == data["f"] }.firstNotNullOfOrNull { hub ->
      Envelope.open(sealed, hub.sealing.privateKey())?.let { it to hub.hubKey }
    } ?: return InboxAction.Drop("no-key-opens-it")

    val root = Json.parse(opened.toString(Charsets.UTF_8))?.value as? Map<*, *>
    val ring = root?.get("ring") as? Map<*, *> ?: return InboxAction.Drop("malformed")
    if (ring["v"] != VERSION) return InboxAction.Drop("unsupported-version")
    val op = ring["op"] as? String ?: return InboxAction.Drop("malformed")
    if (op != "ring" && op != "cancel") return InboxAction.Drop("unknown-op")
    val callId = (ring["cid"] as? String)?.takeIf { SAFE_ID.matches(it) } ?: return InboxAction.Drop("malformed")
    val deviceId = (ring["dev"] as? Double)?.toInt()?.takeIf { it > 0 } ?: return InboxAction.Drop("malformed")
    val expiry = (ring["exp"] as? Double)?.toLong()
    val at = now()
    val left = RingClock.remainingMs(expiry, timing, at)
    val known = remembered(at)
    if (op == "cancel") {
      // Never too old: ending a ring that is already over does nothing.
      remember(known, callId, isCancelled = true, at + maxOf(left, CANCEL_KEPT_MS))
      return InboxAction.Cancel(callId, deviceId, ring["rsn"] == "answered-elsewhere")
    }
    if (marks.isMuted(hubKey)) return InboxAction.Drop("switched-off")
    if (left <= 0) return InboxAction.Drop("expired")
    known[callId]?.let { return InboxAction.Drop(if (it.first) "cancelled-before-ring" else "duplicate") }
    remember(known, callId, isCancelled = false, at + left)
    val name = (ring["nam"] as? String)?.trim()?.take(NAME_MAX)?.takeIf { it.isNotEmpty() }
    val hubId = (ring["hub"] as? String)?.takeIf { SAFE_ID.matches(it) }
    return InboxAction.Ring(SealedRing(callId, deviceId, name, hubId, expiry?.let { at + left }), hubKey)
  }

  /** Call id -> (cancelled, until), the expired ones left out. */
  private fun remembered(at: Long): LinkedHashMap<String, Pair<Boolean, Long>> {
    val known = linkedMapOf<String, Pair<Boolean, Long>>()
    for (line in memory.read()?.split('\n').orEmpty()) {
      val parts = line.split(' ')
      val until = parts.getOrNull(2)?.toLongOrNull() ?: continue
      if (until > at) known[parts[0]] = (parts[1] == "c") to until
    }
    return known
  }

  private fun remember(
    known: LinkedHashMap<String, Pair<Boolean, Long>>, callId: String, isCancelled: Boolean, until: Long,
  ) {
    known.remove(callId)
    known[callId] = isCancelled to until
    while (known.size > REMEMBERED_MAX) known.remove(known.keys.first())
    memory.write(known.entries.joinToString("\n") { "${it.key} ${if (it.value.first) "c" else "r"} ${it.value.second}" })
  }
}
