package expo.modules.dominevopushkit.callpush

import expo.modules.dominevolivecall.HubSend
import expo.modules.dominevolivecall.Json
import java.util.Base64

/** The signing keys of the phone's secure hardware (P-256). */
interface SigningKeys {
  /**
   * A new key whose attestation commits to `challenge`: its certificate chain, leaf first, in DER. `null`, and no key
   * left, when the phone cannot attest a key of its secure hardware.
   */
  fun create(alias: String, challenge: ByteArray): List<ByteArray>?

  /** ECDSA with SHA-256, DER. `null`: the key is lost. */
  fun sign(alias: String, data: ByteArray): ByteArray?

  fun delete(alias: String)
}

data class RegisterInput(
  val hubKey: String,
  /** The hub's own id. */
  val hubId: String?,
  val appId: String,
  val relayBaseUrl: String,
  val appVersion: String?,
)

/** What the hub is given by JavaScript (`registerPush`), then `confirm` with `relayDeviceId`. */
class Registered(
  val relayDeviceId: String,
  val sendCredential: String,
  val publicKeyJwk: String,
  val keyFingerprint: String,
)

class RegisterOutcome(val reason: CallPushReason, val registered: Registered? = null)

class HubStatus(
  val isRegistered: Boolean,
  val relayDeviceId: String?,
  val keyFingerprint: String,
  val needsRegistration: Boolean,
  val hubUpdateNeeded: Boolean,
  val tokenPending: Boolean,
  val credentialExpiresAt: Long?,
)

/**
 * The registrations of this phone for call pushes, one per hub. Every call that reaches the relay waits for it: never
 * on the main thread. One change at a time.
 */
class CallPushRegistrar(
  private val store: CallPushStore,
  private val keys: SigningKeys,
  private val send: HubSend,
  private val marks: SilenceMarks,
  private val newAlias: () -> String,
) {
  private companion object {
    const val APP_VERSION_MAX = 60
    /** The relay's word for an assertion it could not check: asked once more with a fresh challenge. */
    const val LOST_ASSERTION = "assertion refused"
  }

  @Synchronized
  fun register(input: RegisterInput, fcmToken: String): RegisterOutcome {
    if (!Relay.isUsable(input.relayBaseUrl)) return RegisterOutcome(CallPushReason.NOT_SUPPORTED)
    // What an interrupted try left at the relay goes first.
    discard(input.hubKey)
    applyToken(fcmToken)
    val relay = Relay(input.relayBaseUrl, send)
    val issued = relay.challenge()
    val challenge = issued.text("challenge")
    if (!issued.isOk || challenge == null) return RegisterOutcome(failure(issued))
    val alias = newAlias()
    val canonical = Relay.registerCanonical(challenge, input.appId, input.hubId, fcmToken)
    val chain = keys.create(alias, Relay.sha256(canonical))
      ?: return RegisterOutcome(CallPushReason.NO_SECURE_HARDWARE)
    val body = buildList {
      add("platform" to Json.quoted("android"))
      add("appId" to Json.quoted(input.appId))
      input.hubId?.let { add("hubId" to Json.quoted(it)) }
      add("challenge" to Json.quoted(challenge))
      add("fcmToken" to Json.quoted(fcmToken))
      add("attestation" to chain.joinToString(",", "[", "]") { Json.quoted(Base64.getEncoder().encodeToString(it)) })
      input.appVersion?.takeIf { it.isNotEmpty() }?.let { add("appVersion" to Json.quoted(it.take(APP_VERSION_MAX))) }
    }.joinToString(",", "{", "}") { "${Json.quoted(it.first)}:${it.second}" }
    val answer = relay.register(body)
    val relayDeviceId = answer.text("relayDeviceId")
    val sendCredential = answer.text("sendCredential")
    if (!answer.isOk || relayDeviceId == null || sendCredential == null) {
      keys.delete(alias)
      return RegisterOutcome(failure(answer))
    }
    val row = RelayRow(input.relayBaseUrl, relayDeviceId, sendCredential, alias, fcmToken)
    // One sealing key per hub: a ring sealed while the hub learns the new row still opens.
    val sealing = store.read().hubs[input.hubKey]?.sealing ?: SealingKey.generate()
    store.update { state ->
      val old = state.hubs[input.hubKey]
      val record = HubRecord(
        input.hubKey, input.hubId, sealing, old?.active, row, old?.credential,
        needsRegistration = old?.needsRegistration ?: false,
      )
      state.copy(hubs = state.hubs + (input.hubKey to record), fcmToken = fcmToken)
    }
    return RegisterOutcome(
      CallPushReason.OK, Registered(relayDeviceId, sendCredential, sealing.jwk, sealing.fingerprint),
    )
  }

  /**
   * The hub took the registration: it rings from now on. `false`: there is no such registration to take. `asked` is the
   * `SilenceMarks.stamp` of when this was asked: a switch-off made since stays.
   */
  @Synchronized
  fun confirm(hubKey: String, relayDeviceId: String, credential: HubCredential?, asked: Long = marks.stamp()): Boolean {
    val record = store.read().hubs[hubKey] ?: return false
    val row = listOfNotNull(record.pending, record.active).firstOrNull { it.relayDeviceId == relayDeviceId }
      ?: return false
    store.update { state ->
      val replaced = record.active?.takeIf { it.relayDeviceId != relayDeviceId }
      val next = record.with(
        active = row, pending = null, credential = credential ?: record.credential,
        hubUpdateNeeded = false, needsRegistration = false,
      )
      state.copy(hubs = state.hubs + (hubKey to next), retired = state.retired + listOfNotNull(replaced))
    }
    marks.open(hubKey, asked)
    flush()
    return true
  }

  /** The hub did not take the registration (or nobody will ever say): its relay row goes. */
  @Synchronized
  fun discard(hubKey: String) {
    val pending = store.read().hubs[hubKey]?.pending ?: return
    store.update { state ->
      val record = state.hubs[hubKey] ?: return@update state
      val hubs = if (record.active == null) state.hubs - hubKey else state.hubs + (hubKey to record.with(pending = null))
      state.copy(hubs = hubs, retired = state.retired + pending)
    }
    flush()
  }

  /** The new credential of a hub. `false`: no registration for it. */
  @Synchronized
  fun setCredential(hubKey: String, credential: HubCredential): Boolean {
    if (hubKey !in store.read().hubs) return false
    store.update { state ->
      val record = state.hubs[hubKey] ?: return@update state
      state.copy(hubs = state.hubs + (hubKey to record.with(credential = credential)))
    }
    return true
  }

  /**
   * Signed out, another person, or the hub removed. It stops ringing at once, whatever the relay says; the row is
   * revoked with its own credential, now or at a later chance. `null`: every hub.
   */
  @Synchronized
  fun revoke(hubKey: String?): CallPushReason {
    val held = store.read().hubs
    // Nothing of it here: nothing to write (writing seals, with the key store).
    if (if (hubKey == null) held.isEmpty() else hubKey !in held) return flush()
    store.update { state ->
      val gone = if (hubKey == null) state.hubs.values.toList() else listOfNotNull(state.hubs[hubKey])
      state.copy(
        hubs = state.hubs - gone.map { it.hubKey }.toSet(),
        retired = state.retired + gone.flatMap { listOfNotNull(it.active, it.pending) },
      )
    }
    return flush()
  }

  /** `true`: a registration still names another token. */
  fun isTokenPending(): Boolean {
    val state = store.read()
    return state.hubs.values.any { !it.needsRegistration && it.active != null && it.active.fcmToken != state.fcmToken }
  }

  /**
   * The phone's token is `fcmToken`: it is remembered, and given to the relay for every registration that names another
   * one. What cannot be done now is done at the next call. One try per registration.
   */
  @Synchronized
  fun applyToken(fcmToken: String): CallPushReason {
    store.update { it.copy(fcmToken = fcmToken) }
    var reason = CallPushReason.OK
    for (record in store.read().hubs.values.toList()) {
      val row = record.active ?: continue
      if (row.fcmToken == fcmToken || record.needsRegistration) continue
      val body = """{"fcmToken":${Json.quoted(fcmToken)}}"""
      var answer = patchOnce(row, body)
      if (answer?.status == 401 && answer.text("message") == LOST_ASSERTION) answer = patchOnce(row, body)
      // The key is gone, or the relay holds the row no longer: only a new registration serves.
      val isDead = answer == null || answer.status == 401 || answer.status == 403 || answer.status == 404
      val isDone = answer?.isOk == true
      if (isDone || isDead) {
        store.update { state ->
          val now = state.hubs[record.hubKey] ?: return@update state
          val next = if (isDone) now.with(active = row.copy(fcmToken = fcmToken), hubUpdateNeeded = true)
          else now.with(needsRegistration = true)
          state.copy(hubs = state.hubs + (record.hubKey to next))
        }
      }
      if (!isDone) reason = if (isDead) CallPushReason.REFUSED else failure(checkNotNull(answer))
    }
    return reason
  }

  /** `null`: the signing key is lost. */
  private fun patchOnce(row: RelayRow, body: String): RelayReply? {
    val relay = Relay(row.baseUrl, send)
    val issued = relay.challenge()
    val challenge = issued.text("challenge")
    if (!issued.isOk || challenge == null) return RelayReply(null, ByteArray(0))
    val canonical = Relay.assertCanonical("PATCH", row.relayDeviceId, challenge, body)
    val signature = keys.sign(row.signAlias, canonical.toByteArray()) ?: return null
    return relay.patch(row.relayDeviceId, challenge, Base64.getEncoder().encodeToString(signature), body)
  }

  /**
   * Revokes the retired rows. Only an answer that says the row is gone ends what is owed (2xx, 404, 410); anything else
   * keeps it for a later try. The state holds a bounded number of them.
   */
  @Synchronized
  fun flush(): CallPushReason {
    var reason = CallPushReason.OK
    for (row in store.read().retired) {
      val answer = Relay(row.baseUrl, send).revoke(row.relayDeviceId, row.sendCredential)
      if (!answer.isOk && answer.status != 404 && answer.status != 410) {
        reason = answer.reason
        continue
      }
      keys.delete(row.signAlias)
      store.update { state -> state.copy(retired = state.retired.filterNot { it.relayDeviceId == row.relayDeviceId }) }
    }
    return reason
  }

  /** The hub was told (`updatePush`, `callPush: true`). */
  @Synchronized
  fun acknowledgeHubUpdate(hubKey: String) {
    store.update { state ->
      val record = state.hubs[hubKey] ?: return@update state
      state.copy(hubs = state.hubs + (hubKey to record.with(hubUpdateNeeded = false)))
    }
  }

  fun status(hubKey: String): HubStatus? {
    val state = store.read()
    val record = state.hubs[hubKey] ?: return null
    return HubStatus(
      record.active != null, record.active?.relayDeviceId, record.sealing.fingerprint, record.needsRegistration,
      record.hubUpdateNeeded, record.active != null && record.active.fcmToken != state.fcmToken,
      record.credential?.expiresAt,
    )
  }

  private fun failure(reply: RelayReply): CallPushReason =
    if (reply.isOk) CallPushReason.REFUSED else reply.reason
}
