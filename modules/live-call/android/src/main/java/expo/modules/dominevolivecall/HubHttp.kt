package expo.modules.dominevolivecall

/** One request to a hub or the relay. It prints nothing: a header and the body may hold a secret. */
class HubHttpRequest(
  val url: String, val headers: Map<String, String>, val body: ByteArray? = null, val method: String = "POST",
)

/** One request to a hub: the status (`null` when there was no answer) and the body. It may answer on any thread. */
fun interface HubSend {
  fun send(request: HubHttpRequest, answered: (status: Int?, body: ByteArray) -> Unit)
}

/**
 * What a call may do its sound with: one camera, for a while. Given by the hub for one ring. `other`: another address of
 * the same hub, tried when a line to `address` is lost before the hub greets it.
 */
data class CallPass(val address: String, val camera: Int, val token: Secret, val other: String? = null)

/** The token of the pass a call uses now: asked again during the call, it changes under the requests. */
internal class PassToken(token: Secret) {
  @Volatile
  var current = token
    private set

  fun replace(next: Secret) {
    current = next
  }
}

/** The hub's answer about the pass of a ring (`call-live/<callId>`). */
sealed class PassOutcome(val word: String) {
  data class Pass(val pass: CallPass) : PassOutcome("pass")
  /** The hub does not know the call: it is over. */
  data object Unknown : PassOutcome("unknown")
  /** The phone's credential may not ask. */
  data object Scope : PassOutcome("scope")
  /** The person may not view the camera any more. */
  data object NoAccess : PassOutcome("no-access")
  data object Unreachable : PassOutcome("unreachable")
  data object Malformed : PassOutcome("malformed")

  companion object {
    /**
     * `asked`: the address the question went to, which has just answered: it is tried first, `hubBase` after it. Both
     * only when https; a hub with no public endpoint names no `hubBase`.
     */
    fun read(status: Int?, body: ByteArray, camera: Int, asked: String?): PassOutcome {
      val fields = if (body.size <= HubRequest.BODY_MAX_BYTES) HubRequest.fields(body) else null
      val reason = fields?.get("reason") as? String
      return when (status) {
        200 -> passOf(fields, camera, asked)
        401 -> Scope
        403 -> when (reason) {
          "no-access" -> NoAccess
          "scope" -> Scope
          else -> Unreachable
        }
        404 -> if (reason == "unknown") Unknown else Unreachable
        else -> Unreachable
      }
    }

    private fun passOf(fields: Map<*, *>?, camera: Int, asked: String?): PassOutcome {
      val token = fields?.get("token") as? String
      if (fields == null || fields["deviceId"] != camera.toDouble() || token.isNullOrEmpty()) return Malformed
      val usable = listOfNotNull(asked, fields["hubBase"] as? String)
        .filter { CarrierRoute.of(it) == CarrierRoute.SOCKET }
      val address = usable.firstOrNull() ?: return Malformed
      return Pass(CallPass(address, camera, Secret(token), usable.drop(1).firstOrNull { it != address }))
    }
  }
}

/** The requests of a call to its hub. A secret is in a header or in a body, never in an address. */
internal object HubRequest {
  const val BODY_MAX_BYTES = 64 * 1024

  /**
   * The way into the hub with `pass`, at `address`. Once `isOver` says so, nothing more is asked. `token`: the one of
   * the pass as it is when a request is made. `refused`: the hub said no to the token itself.
   */
  fun access(
    pass: CallPass,
    send: HubSend,
    isOver: () -> Boolean,
    address: String = pass.address,
    token: PassToken = PassToken(pass.token),
    refused: () -> Unit = {},
  ): HubAccess {
    fun ask(request: HubHttpRequest?, answered: (Int?, ByteArray) -> Unit) {
      if (isOver() || request == null) answered(null, ByteArray(0)) else send.send(request, answered)
    }
    val ticket: ((Secret?) -> Unit) -> Unit = { answered ->
      ask(procedure(address, token.current, "auth.mintSocketTicket", livePlane())) { status, body ->
        if (status == 401 || status == 403) refused()
        answered(result("ticket", status, body))
      }
    }
    return HubAccess(
      address,
      ticket,
      channel = { offer, answered ->
        ticket { minted ->
          if (minted == null) {
            answered(null)
          } else {
            val input = livePlane() + mapOf("ticket" to minted.exposed, "offer" to offer.exposed)
            ask(procedure(address, token.current, "auth.openMediaChannel", input)) { status, body ->
              if (status == 401 || status == 403) refused()
              answered(result("answer", status, body))
            }
          }
        }
      },
      talkSession = { camera, renew, answered ->
        ask(talk(address, camera, token.current, renew)) { status, body ->
          // Not a 403: that can be a person who may not talk.
          if (status == 401) refused()
          answered(talkReply(status, body))
        }
      },
    )
  }

  private fun livePlane() = mapOf("addonId" to "stream-broker", "prefix" to "live-ws")

  /** The talk session of `camera`: a new one, or `renew` once more. */
  fun talk(address: String, camera: Int, token: Secret, renew: Secret?): HubHttpRequest? {
    val headers = renew?.let { mapOf(LiveProtocol.TALK_SESSION_HEADER to it.exposed) }.orEmpty()
    return post(address, "addon/stream-broker/talk/$camera/session", token, headers)
  }

  fun talkReply(status: Int?, body: ByteArray): TalkReply {
    val fields = fields(body)
    val session = fields?.get("sid") as? String
    if (status == 201 && session != null) return TalkReply.Granted(Secret(session))
    return TalkReply.Refused(status, fields?.get("reason") as? String)
  }

  fun fields(body: ByteArray): Map<*, *>? = Json.parse(body.toString(Charsets.UTF_8))?.value as? Map<*, *>

  /** A mutation of the hub's API, whose values travel inside `json`. */
  private fun procedure(address: String, token: Secret, name: String, input: Map<String, String>): HubHttpRequest? {
    val members = input.toSortedMap().entries.joinToString(",") { "${Json.quoted(it.key)}:${Json.quoted(it.value)}" }
    val body = """{"json":{$members}}""".toByteArray()
    return post(address, "trpc/$name", token, mapOf("Content-Type" to "application/json"), body)
  }

  private fun result(name: String, status: Int?, body: ByteArray): Secret? {
    if (status != 200) return null
    val data = (fields(body)?.get("result") as? Map<*, *>)?.get("data") as? Map<*, *>
    val value = (data?.get("json") as? Map<*, *>)?.get(name) as? String
    return value?.let(::Secret)
  }

  private fun post(
    address: String, path: String, token: Secret, headers: Map<String, String>, body: ByteArray? = null,
  ): HubHttpRequest? {
    if (CarrierRoute.of(address) == null) return null
    val url = address.removeSuffix("/") + "/" + path
    return HubHttpRequest(url, mapOf("Authorization" to "Bearer ${token.exposed}") + headers, body)
  }
}
