package expo.modules.dominevopushkit.callpush

import expo.modules.dominevolivecall.Json
import java.util.Base64

/** One row of this phone at a relay: what sends to it, what proves it is this phone, and the token it holds. */
data class RelayRow(
  val baseUrl: String,
  val relayDeviceId: String,
  val sendCredential: String,
  val signAlias: String,
  val fcmToken: String,
) {
  override fun toString() = "RelayRow"
}

/** The hub's extension credential of this phone: it asks for the pass of a ring. */
data class HubCredential(val apiBaseUrl: String, val token: String, val expiresAt: Long) {
  override fun toString() = "HubCredential"
}

/**
 * This phone's registration for one hub. `active` rings. `pending` is at the relay but the hub has not said it took it:
 * it does not ring.
 */
class HubRecord(
  val hubKey: String,
  val hubId: String?,
  val sealing: SealingKey,
  val active: RelayRow? = null,
  val pending: RelayRow? = null,
  val credential: HubCredential? = null,
  /** The relay has a new token: the hub is to be told that calls go to this phone again. */
  val hubUpdateNeeded: Boolean = false,
  val needsRegistration: Boolean = false,
) {
  fun with(
    hubId: String? = this.hubId,
    active: RelayRow? = this.active,
    pending: RelayRow? = this.pending,
    credential: HubCredential? = this.credential,
    hubUpdateNeeded: Boolean = this.hubUpdateNeeded,
    needsRegistration: Boolean = this.needsRegistration,
  ) = HubRecord(hubKey, hubId, sealing, active, pending, credential, hubUpdateNeeded, needsRegistration)
}

data class CallPushState(
  val hubs: Map<String, HubRecord> = emptyMap(),
  /** Rows to be revoked at their relay, kept until it has answered. */
  val retired: List<RelayRow> = emptyList(),
  val fcmToken: String? = null,
)

/** One text kept on the phone. `read` answers `null` when there is none, or when it cannot be opened any more. */
interface Vault {
  fun read(): String?
  fun write(text: String)
}

/** The state of the call pushes. One per process: changes are made one at a time. */
class CallPushStore(private val vault: Vault) {
  private companion object {
    const val RETIRED_MAX = 16
  }

  @Synchronized
  fun read(): CallPushState = vault.read()?.let(::decode) ?: CallPushState()

  @Synchronized
  fun update(change: (CallPushState) -> CallPushState): CallPushState {
    val next = change(read()).let { it.copy(retired = it.retired.takeLast(RETIRED_MAX)) }
    vault.write(encode(next))
    return next
  }

  private fun encode(state: CallPushState): String = write(
    mapOf(
      "token" to state.fcmToken,
      "retired" to state.retired.map(::row),
      "hubs" to state.hubs.values.map { hub ->
        mapOf(
          "key" to hub.hubKey, "hub" to hub.hubId, "jwk" to hub.sealing.jwk, "print" to hub.sealing.fingerprint,
          "secret" to Base64.getEncoder().encodeToString(hub.sealing.pkcs8),
          "active" to hub.active?.let(::row), "pending" to hub.pending?.let(::row),
          "credential" to hub.credential?.let {
            mapOf("url" to it.apiBaseUrl, "token" to it.token, "until" to it.expiresAt)
          },
          "tellHub" to hub.hubUpdateNeeded, "redo" to hub.needsRegistration,
        )
      },
    ),
  )

  private fun row(row: RelayRow) = mapOf(
    "url" to row.baseUrl, "id" to row.relayDeviceId, "send" to row.sendCredential, "alias" to row.signAlias,
    "token" to row.fcmToken,
  )

  private fun write(value: Any?): String = when (value) {
    null -> "null"
    is String -> Json.quoted(value)
    is Map<*, *> -> value.entries.joinToString(",", "{", "}") { "${Json.quoted(it.key as String)}:${write(it.value)}" }
    is List<*> -> value.joinToString(",", "[", "]", transform = ::write)
    else -> value.toString()
  }

  /** A text this code did not write is no state. */
  private fun decode(text: String): CallPushState? {
    val root = Json.parse(text)?.value as? Map<*, *> ?: return null
    val hubs = (root["hubs"] as? List<*>).orEmpty().mapNotNull(::hub)
    return CallPushState(
      hubs.associateBy { it.hubKey },
      (root["retired"] as? List<*>).orEmpty().mapNotNull(::rowOf),
      root["token"] as? String,
    )
  }

  private fun rowOf(value: Any?): RelayRow? {
    val map = value as? Map<*, *> ?: return null
    fun text(name: String) = map[name] as? String
    return RelayRow(
      text("url") ?: return null, text("id") ?: return null, text("send") ?: return null,
      text("alias") ?: return null, text("token") ?: return null,
    )
  }

  private fun hub(value: Any?): HubRecord? {
    val map = value as? Map<*, *> ?: return null
    fun text(name: String) = map[name] as? String
    val secret = text("secret") ?: return null
    val sealing = SealingKey(text("jwk") ?: return null, text("print") ?: return null, Base64.getDecoder().decode(secret))
    val credential = (map["credential"] as? Map<*, *>)?.let {
      HubCredential(
        it["url"] as? String ?: return@let null, it["token"] as? String ?: return@let null,
        (it["until"] as? Double)?.toLong() ?: return@let null,
      )
    }
    return HubRecord(
      text("key") ?: return null, text("hub"), sealing, rowOf(map["active"]), rowOf(map["pending"]), credential,
      map["tellHub"] == true, map["redo"] == true,
    )
  }
}
