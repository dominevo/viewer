package expo.modules.dominevopushkit.callpush

import expo.modules.dominevolivecall.CarrierRoute
import expo.modules.dominevolivecall.HubHttpRequest
import expo.modules.dominevolivecall.HubSend
import expo.modules.dominevolivecall.Json
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

internal class RelayReply(val status: Int?, val body: ByteArray) {
  val fields: Map<*, *>? get() = Json.parse(body.toString(Charsets.UTF_8))?.value as? Map<*, *>
  val isOk: Boolean get() = status in 200..299

  fun text(name: String): String? = (fields?.get(name) as? String)?.takeIf { it.isNotEmpty() }

  /** The one mapping of the relay's answers to a reason. A relay without Android answers 400 or 404. */
  val reason: CallPushReason
    get() = when {
      status == null -> CallPushReason.UNREACHABLE
      isOk -> CallPushReason.OK
      status == 400 || status == 404 -> CallPushReason.NOT_SUPPORTED
      status == 503 && text("status") == "android-not-configured" -> CallPushReason.NOT_CONFIGURED
      status == 429 || status >= 500 -> CallPushReason.UNREACHABLE
      else -> CallPushReason.REFUSED
    }
}

/** The requests to the push relay, over https only. Waits for each answer: never on the main thread. */
internal class Relay(baseUrl: String, private val send: HubSend) {
  companion object {
    private const val PREFIX = "/api/v1/relay"
    private const val WAIT_SECONDS = 12L

    fun isUsable(baseUrl: String): Boolean = CarrierRoute.of(baseUrl) == CarrierRoute.SOCKET

    fun sha256(text: String): ByteArray = MessageDigest.getInstance("SHA-256").digest(text.toByteArray())

    /** What the attestation of a new key commits to (the relay hashes it the same way). */
    fun registerCanonical(challenge: String, appId: String, hubId: String?, fcmToken: String): String =
      listOf("v1", "register", challenge, appId, hubId.orEmpty(), fcmToken).joinToString("|")

    fun assertCanonical(method: String, relayDeviceId: String, challenge: String, body: String): String =
      listOf("v1", "assert", method, "$PREFIX/devices/$relayDeviceId", challenge, hex(sha256(body))).joinToString("|")

    private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }
  }

  private val base = baseUrl.trimEnd('/')

  fun challenge(): RelayReply = ask("POST", "/challenge", emptyMap(), null)

  fun register(body: String): RelayReply = ask("POST", "/devices", JSON, body)

  fun patch(relayDeviceId: String, challenge: String, assertion: String, body: String): RelayReply = ask(
    "PATCH", "/devices/$relayDeviceId", JSON + ("x-relay-challenge" to challenge) + ("x-relay-assertion" to assertion),
    body,
  )

  fun revoke(relayDeviceId: String, credential: String): RelayReply =
    ask("DELETE", "/devices/$relayDeviceId", mapOf("Authorization" to "Bearer $credential"), null)

  private val JSON get() = mapOf("Content-Type" to "application/json")

  private fun ask(method: String, path: String, headers: Map<String, String>, body: String?): RelayReply {
    val done = CountDownLatch(1)
    var reply = RelayReply(null, ByteArray(0))
    send.send(HubHttpRequest("$base$PREFIX$path", headers, body?.toByteArray(), method)) { status, answer ->
      reply = RelayReply(status, answer)
      done.countDown()
    }
    done.await(WAIT_SECONDS, TimeUnit.SECONDS)
    return reply
  }
}
