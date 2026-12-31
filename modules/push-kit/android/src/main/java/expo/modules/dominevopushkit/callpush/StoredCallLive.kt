package expo.modules.dominevopushkit.callpush

import expo.modules.dominevolivecall.CallLive
import expo.modules.dominevolivecall.CallLiveVerb
import expo.modules.dominevolivecall.CarrierRoute
import expo.modules.dominevolivecall.DoorbellRing
import expo.modules.dominevolivecall.HubHttpRequest
import expo.modules.dominevolivecall.HubSend

/**
 * `call-live/<callId>` of the hub that rang, asked with this phone's extension credential, over https only: GET the
 * pass, POST that it answered, DELETE that it hung up. Without a credential that may be used nothing is sent.
 */
class StoredCallLive(
  private val store: CallPushStore,
  private val send: HubSend,
  private val now: () -> Long,
) : CallLive {
  private companion object {
    const val NAMESPACE = "addon/provider-personal-devices"
    val SAFE_ID = Regex("^[A-Za-z0-9._:-]{1,128}$")
  }

  override fun ask(verb: CallLiveVerb, ring: DoorbellRing, answered: (Int?, ByteArray, String?) -> Unit) {
    val credential = ring.hubKey?.let { store.read().hubs[it] }?.credential
    val request = credential?.takeIf { it.expiresAt > now() }?.let { request(verb, ring.callId, it) }
    if (credential == null || request == null) return answered(null, ByteArray(0), null)
    send.send(request) { status, body ->
      // A credential the hub refuses is not sent again.
      if (status == 401) forget(checkNotNull(ring.hubKey), credential)
      answered(status, body, credential.apiBaseUrl)
    }
  }

  private fun request(verb: CallLiveVerb, callId: String, credential: HubCredential): HubHttpRequest? {
    if (CarrierRoute.of(credential.apiBaseUrl) != CarrierRoute.SOCKET) return null
    if (!SAFE_ID.matches(callId) || callId == "." || callId == "..") return null
    val url = "${credential.apiBaseUrl.trimEnd('/')}/$NAMESPACE/call-live/$callId"
    val headers = mapOf("Authorization" to "Bearer ${credential.token}")
    return when (verb) {
      CallLiveVerb.GET -> HubHttpRequest(url, headers, method = "GET")
      CallLiveVerb.ANSWERED -> HubHttpRequest(
        url, headers + ("Content-Type" to "application/json"), """{"answered":true}""".toByteArray(),
      )
      CallLiveVerb.HANG_UP -> HubHttpRequest(url, headers, method = "DELETE")
    }
  }

  private fun forget(hubKey: String, refused: HubCredential) {
    store.update { state ->
      val record = state.hubs[hubKey]?.takeIf { it.credential == refused } ?: return@update state
      val next = HubRecord(
        record.hubKey, record.hubId, record.sealing, record.active, record.pending, null, record.hubUpdateNeeded,
        record.needsRegistration,
      )
      state.copy(hubs = state.hubs + (hubKey to next))
    }
  }
}
