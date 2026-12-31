package expo.modules.dominevopushkit

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import android.util.Base64
import android.util.Log
import androidx.annotation.RequiresApi
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailabilityLight
import com.google.android.gms.tasks.Tasks
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import expo.modules.dominevolivecall.HubSender
import expo.modules.dominevopushkit.callpush.CallPushReason
import expo.modules.dominevopushkit.callpush.CallPushRegistrar
import expo.modules.dominevopushkit.callpush.CallPushStore
import expo.modules.dominevopushkit.callpush.RingInbox
import expo.modules.dominevopushkit.callpush.SigningKeys
import expo.modules.dominevopushkit.callpush.Vault
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The call pushes of this phone (planning#1756): one state, registrar and inbox per process, shared by the message
 * service, the module and the ring. Registration needs Android 8, the calls' own system layer.
 */
internal object CallPush {
  const val TAG = "PushKitCall"
  private const val PREFS = "dominevo-push-kit-call"

  /** The registrar waits for the relay: everything that may reach it runs here. */
  val work = Executors.newSingleThreadExecutor { Thread(it, "call-push") }
  val sender by lazy { HubSender() }

  val isSupported: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O

  private var stored: CallPushStore? = null
  private var registering: CallPushRegistrar? = null
  private var receiving: RingInbox? = null

  @Synchronized
  fun store(context: Context): CallPushStore =
    stored ?: CallPushStore(SealedVault(context.applicationContext)).also { stored = it }

  @Synchronized
  fun registrar(context: Context): CallPushRegistrar = registering ?: CallPushRegistrar(
    store(context), HardwareKeys(), sender,
  ) { "dominevo-call-sign-${UUID.randomUUID()}" }.also { registering = it }

  @Synchronized
  fun inbox(context: Context): RingInbox = receiving ?: RingInbox(
    store(context), PlainVault(context.applicationContext, "rings"), System::currentTimeMillis,
  ).also { receiving = it }

  /** Call ids and their expiry: nothing secret. */
  private class PlainVault(context: Context, private val name: String) : Vault {
    private val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    override fun read(): String? = prefs.getString(name, null)
    override fun write(text: String) {
      prefs.edit().putString(name, text).commit()
    }
  }

  /**
   * The state, sealed with an AES key of the Android Keystore. A state that cannot be opened any more (the key was
   * invalidated, or the file came from another phone) is none: the phone registers again.
   */
  private class SealedVault(context: Context) : Vault {
    private val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** A passing failure of the Keystore is thrown, not read as "none": a change must not write over what is there. */
    override fun read(): String? {
      val stored = prefs.getString(NAME, null) ?: return null
      val key = key() ?: return null
      return try {
        val bytes = Base64.decode(stored, Base64.NO_WRAP)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, bytes, 0, IV_BYTES))
        String(cipher.doFinal(bytes, IV_BYTES, bytes.size - IV_BYTES), Charsets.UTF_8)
      } catch (error: AEADBadTagException) {
        lost(error)
      } catch (error: KeyPermanentlyInvalidatedException) {
        lost(error)
      }
    }

    private fun lost(error: Exception): String? {
      Log.w(TAG, "the stored registrations cannot be opened: ${error.javaClass.simpleName}")
      return null
    }

    override fun write(text: String) {
      val sealed = try {
        seal(text, key() ?: newKey())
      } catch (_: Exception) {
        // A key that no longer works is replaced.
        seal(text, newKey())
      }
      prefs.edit().putString(NAME, sealed).commit()
    }

    private fun seal(text: String, key: SecretKey): String {
      val cipher = Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, key) }
      return Base64.encodeToString(cipher.iv + cipher.doFinal(text.toByteArray()), Base64.NO_WRAP)
    }

    private fun key(): SecretKey? = keyStore().getKey(ALIAS, null) as? SecretKey

    private fun newKey(): SecretKey {
      val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build()
      return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE).apply { init(spec) }.generateKey()
    }

    private companion object {
      const val NAME = "state"
      const val ALIAS = "dominevo-call-state"
      const val TRANSFORMATION = "AES/GCM/NoPadding"
      const val IV_BYTES = 12
      const val TAG_BITS = 128
    }
  }

  private const val KEYSTORE = "AndroidKeyStore"

  private fun keyStore(): KeyStore = KeyStore.getInstance(KEYSTORE).apply { load(null) }

  /** P-256 keys that never leave the secure hardware: StrongBox when the phone has one, else its normal one. */
  private class HardwareKeys : SigningKeys {
    override fun create(alias: String, challenge: ByteArray): List<ByteArray>? {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return null
      return try {
        val strongBox = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && generatedInStrongBox(alias, challenge)
        if (!strongBox) generate(alias, challenge, false)
        val chain = keyStore().getCertificateChain(alias)
        if (chain == null || chain.size < 2 || !isInHardware(alias)) {
          delete(alias)
          null
        } else {
          chain.map { it.encoded }
        }
      } catch (error: Exception) {
        // A phone that cannot attest says so with a provider's exception.
        Log.w(TAG, "no attested key: ${error.javaClass.simpleName}")
        delete(alias)
        null
      }
    }

    @RequiresApi(Build.VERSION_CODES.P)
    private fun generatedInStrongBox(alias: String, challenge: ByteArray): Boolean = try {
      generate(alias, challenge, true)
      true
    } catch (_: StrongBoxUnavailableException) {
      false
    } catch (_: java.security.ProviderException) {
      false
    }

    @RequiresApi(Build.VERSION_CODES.N)
    private fun generate(alias: String, challenge: ByteArray, strongBox: Boolean) {
      val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN)
        .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
        .setDigests(KeyProperties.DIGEST_SHA256)
        .setAttestationChallenge(challenge)
      if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) spec.setIsStrongBoxBacked(true)
      KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, KEYSTORE).apply { initialize(spec.build()) }
        .generateKeyPair()
    }

    private fun isInHardware(alias: String): Boolean {
      val key = keyStore().getKey(alias, null) as PrivateKey
      val info = KeyFactory.getInstance(key.algorithm, KEYSTORE).getKeySpec(key, KeyInfo::class.java)
      @Suppress("DEPRECATION")
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return info.isInsideSecureHardware
      return info.securityLevel == KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT ||
        info.securityLevel == KeyProperties.SECURITY_LEVEL_STRONGBOX ||
        info.securityLevel == KeyProperties.SECURITY_LEVEL_UNKNOWN_SECURE
    }

    override fun sign(alias: String, data: ByteArray): ByteArray? = try {
      (keyStore().getKey(alias, null) as? PrivateKey)?.let {
        Signature.getInstance("SHA256withECDSA").run {
          initSign(it)
          update(data)
          sign()
        }
      }
    } catch (error: java.security.GeneralSecurityException) {
      Log.w(TAG, "the signing key cannot be used: ${error.javaClass.simpleName}")
      null
    }

    override fun delete(alias: String) {
      try {
        keyStore().deleteEntry(alias)
      } catch (_: java.security.KeyStoreException) {
        // Nothing to delete.
      }
    }
  }
}

/**
 * Firebase, started by code from the four values the build wrote into the app's strings; empty ones are "not
 * configured" and nothing starts. It is the default app, the only one `FirebaseMessaging` serves.
 */
internal object CallFirebase {
  private const val TOKEN_WAIT_SECONDS = 15L

  /** What stands in the way of call pushes on this phone and build. */
  fun availability(context: Context): CallPushReason = when {
    !CallPush.isSupported -> CallPushReason.NOT_SUPPORTED
    options(context) == null -> CallPushReason.NOT_CONFIGURED
    GoogleApiAvailabilityLight.getInstance().isGooglePlayServicesAvailable(context) != ConnectionResult.SUCCESS ->
      CallPushReason.NO_GOOGLE_SERVICES
    else -> CallPushReason.OK
  }

  @Synchronized
  fun start(context: Context): Boolean {
    if (FirebaseApp.getApps(context).isNotEmpty()) return true
    FirebaseApp.initializeApp(context.applicationContext, options(context) ?: return false)
    return true
  }

  /** `null`: no token now. Blocks: never on the main thread. */
  fun token(context: Context): String? {
    if (!start(context)) return null
    return try {
      Tasks.await(FirebaseMessaging.getInstance().token, TOKEN_WAIT_SECONDS, TimeUnit.SECONDS)
    } catch (error: Exception) {
      Log.w(CallPush.TAG, "no push token: ${error.javaClass.simpleName}")
      null
    }
  }

  private fun options(context: Context): FirebaseOptions? {
    val values = listOf(
      R.string.dominevo_firebase_project_id, R.string.dominevo_firebase_application_id,
      R.string.dominevo_firebase_api_key, R.string.dominevo_firebase_sender_id,
    ).map(context::getString)
    if (values.any(String::isEmpty)) return null
    val (project, application, apiKey, sender) = values
    return FirebaseOptions.Builder()
      .setProjectId(project).setApplicationId(application).setApiKey(apiKey).setGcmSenderId(sender).build()
  }
}
