package expo.modules.dominevopushkit

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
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
import expo.modules.dominevopushkit.callpush.FileVault
import expo.modules.dominevopushkit.callpush.KeyAcceptance
import expo.modules.dominevopushkit.callpush.RingInbox
import expo.modules.dominevopushkit.callpush.SealedVault
import expo.modules.dominevopushkit.callpush.SilenceMarks
import expo.modules.dominevopushkit.callpush.SigningKeys
import expo.modules.dominevopushkit.callpush.VaultKey
import java.io.File
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

/**
 * The call pushes of this phone (planning#1756): one state, registrar and inbox per process, shared by the message
 * service, the module and the ring. Registration needs Android 8, the calls' own system layer.
 */
internal object CallPush {
  const val TAG = "PushKitCall"
  /** Under `noBackupFilesDir`: neither a backup nor a device transfer takes it. */
  private const val DIRECTORY = "dominevo-push-kit-call"

  /** The registrar waits for the relay: everything that may reach it runs here. */
  val work = Executors.newSingleThreadExecutor { Thread(it, "call-push") }
  val sender by lazy { HubSender() }

  val isSupported: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O

  private var stored: CallPushStore? = null
  private var muted: SilenceMarks? = null
  private var registering: CallPushRegistrar? = null
  private var receiving: RingInbox? = null

  private fun vault(context: Context, name: String) =
    FileVault(File(context.applicationContext.noBackupFilesDir, DIRECTORY), name)

  @Synchronized
  fun marks(context: Context): SilenceMarks = muted ?: SilenceMarks(vault(context, "muted")).also { muted = it }

  @Synchronized
  fun store(context: Context): CallPushStore = stored ?: CallPushStore(
    SealedVault(vault(context, "state"), KeystoreVaultKey, { it is KeyPermanentlyInvalidatedException }) {
      Log.w(TAG, "the stored registrations cannot be opened: ${it.javaClass.simpleName}")
    },
  ).also { stored = it }

  @Synchronized
  fun registrar(context: Context): CallPushRegistrar = registering ?: CallPushRegistrar(
    store(context), HardwareKeys(), sender, marks(context),
  ) { "dominevo-call-sign-${UUID.randomUUID()}" }.also { registering = it }

  @Synchronized
  fun inbox(context: Context): RingInbox = receiving ?: RingInbox(
    store(context), marks(context), vault(context, "rings"), System::currentTimeMillis,
  ).also { receiving = it }

  private object KeystoreVaultKey : VaultKey {
    private const val ALIAS = "dominevo-call-state"

    override fun existing(): SecretKey? = keyStore().getKey(ALIAS, null) as? SecretKey

    override fun create(): SecretKey {
      val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build()
      return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE).apply { init(spec) }.generateKey()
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
        if (chain == null || !KeyAcceptance.accepts(chain.size, isInHardware(alias))) {
          Log.w(TAG, KeyAcceptance.refusal(Build.VERSION.SDK_INT, securityLevel(alias), chain?.size ?: 0))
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

    private fun keyInfo(alias: String): KeyInfo {
      val key = keyStore().getKey(alias, null) as PrivateKey
      return KeyFactory.getInstance(key.algorithm, KEYSTORE).getKeySpec(key, KeyInfo::class.java)
    }

    private fun securityLevel(alias: String): Int =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) keyInfo(alias).securityLevel else 0

    private fun isInHardware(alias: String): Boolean {
      val info = keyInfo(alias)
      @Suppress("DEPRECATION")
      val isInside = info.isInsideSecureHardware
      val level = securityLevel(alias)
      return KeyAcceptance.isInHardware(Build.VERSION.SDK_INT, isInside, level)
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
