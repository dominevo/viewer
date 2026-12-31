package expo.modules.dominevopushkit

import android.content.Context
import androidx.core.app.NotificationManagerCompat
import expo.modules.dominevopushkit.callpush.CallPushReason
import expo.modules.dominevopushkit.callpush.HubCredential
import expo.modules.dominevopushkit.callpush.RegisterInput
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The JS side of the Android call pushes: registration per hub (`src/android-call-push.ts`). Android only. */
class AndroidCallPushModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("PushKitCallPush")

    AsyncFunction("readiness") {
      mapOf(
        "reason" to CallFirebase.availability(context).word,
        "notificationsAllowed" to NotificationManagerCompat.from(context).areNotificationsEnabled(),
        "fullScreenAllowed" to RingNotifier.canUseFullScreenIntent(context),
      )
    }

    AsyncFunction("register") {
      hubKey: String, relayBaseUrl: String, appId: String, hubId: String?, appVersion: String?, promise: Promise ->
      later(promise) { context ->
        val availability = CallFirebase.availability(context)
        if (availability != CallPushReason.OK) return@later mapOf("reason" to availability.word)
        val token = CallFirebase.token(context)
          ?: return@later mapOf("reason" to CallPushReason.UNREACHABLE.word)
        val outcome = CallPush.registrar(context)
          .register(RegisterInput(hubKey, hubId, appId, relayBaseUrl, appVersion), token)
        val made = outcome.registered ?: return@later mapOf("reason" to outcome.reason.word)
        mapOf(
          "reason" to outcome.reason.word,
          "relayDeviceId" to made.relayDeviceId,
          "sendCredential" to made.sendCredential,
          "publicKeyJwk" to made.publicKeyJwk,
          "keyFingerprint" to made.keyFingerprint,
        )
      }
    }

    AsyncFunction("confirm") {
      hubKey: String, relayDeviceId: String, apiBaseUrl: String?, token: String?, expiresAt: Double?, promise: Promise ->
      val asked = CallPush.marks(context).stamp()
      later(promise) { context ->
        val credential = if (apiBaseUrl != null && token != null && expiresAt != null) {
          HubCredential(apiBaseUrl, token, expiresAt.toLong())
        } else null
        CallPush.registrar(context).confirm(hubKey, relayDeviceId, credential, asked)
      }
    }

    AsyncFunction("setCredential") {
      hubKey: String, apiBaseUrl: String, token: String, expiresAt: Double, promise: Promise ->
      later(promise) { context ->
        CallPush.registrar(context).setCredential(hubKey, HubCredential(apiBaseUrl, token, expiresAt.toLong()))
      }
    }

    AsyncFunction("discard") { hubKey: String, promise: Promise ->
      later(promise) { context -> CallPush.registrar(context).discard(hubKey) }
    }

    AsyncFunction("revoke") { hubKey: String?, promise: Promise ->
      // At once, before the queue: a registration waiting for the relay must not keep the phone ringing.
      CallPush.marks(context).mute(hubKey)
      later(promise) { context ->
        if (CallPush.isSupported) CallPush.registrar(context).revoke(hubKey).word else CallPushReason.OK.word
      }
    }

    AsyncFunction("refresh") { promise: Promise ->
      later(promise) { context -> refresh(context).word }
    }

    AsyncFunction("status") { hubKey: String, promise: Promise ->
      later(promise) { context ->
        CallPush.registrar(context).status(hubKey)?.let {
          mapOf(
            "registered" to it.isRegistered,
            "relayDeviceId" to it.relayDeviceId,
            "keyFingerprint" to it.keyFingerprint,
            "needsRegistration" to it.needsRegistration,
            "hubUpdateNeeded" to it.hubUpdateNeeded,
            "tokenPending" to it.tokenPending,
            "credentialExpiresAt" to it.credentialExpiresAt?.toDouble(),
          )
        }
      }
    }

    AsyncFunction("acknowledgeHubUpdate") { hubKey: String, promise: Promise ->
      later(promise) { context -> CallPush.registrar(context).acknowledgeHubUpdate(hubKey) }
    }
  }

  /** The token as it is now, given to the relay where it differs; and the revocations still owed. */
  private fun refresh(context: Context): CallPushReason {
    if (!CallPush.isSupported) return CallPushReason.NOT_SUPPORTED
    val registrar = CallPush.registrar(context)
    val revoked = registrar.flush()
    // A phone with no registration starts nothing of Firebase.
    if (CallPush.store(context).read().hubs.isEmpty()) return revoked
    val availability = CallFirebase.availability(context)
    if (availability != CallPushReason.OK) return availability
    val token = CallFirebase.token(context) ?: return CallPushReason.UNREACHABLE
    val applied = registrar.applyToken(token)
    return if (applied == CallPushReason.OK) revoked else applied
  }

  private fun later(promise: Promise, run: (Context) -> Any?) {
    val context = context
    CallPush.work.execute {
      try {
        val result = run(context)
        promise.resolve(if (result is Unit) null else result)
      } catch (error: Exception) {
        // The message of a failure may hold what a request carried: its kind only.
        promise.reject("ERR_CALL_PUSH", "call push failed: ${error.javaClass.simpleName}", null)
      }
    }
  }
}
