package expo.modules.dominevopushkit.callpush

import java.io.File
import java.util.Base64
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** One text in a file of `directory`. The app gives the directory that no backup and no device transfer takes. */
class FileVault(private val directory: File, private val name: String) : Vault {
  private val file get() = File(directory, name)

  override fun read(): String? = if (file.isFile) file.readText() else null

  override fun write(text: String) {
    directory.mkdirs()
    val next = File(directory, "$name.next")
    next.writeText(text)
    if (!next.renameTo(file)) file.writeText(text)
  }
}

/** The key of the sealed state, in the phone's key store. */
interface VaultKey {
  fun existing(): SecretKey?
  fun create(): SecretKey
}

/**
 * A text sealed with AES-GCM. A state that cannot be opened any more (the key was invalidated, or the file came from
 * another phone) is none: the phone registers again. A passing failure of the key store is thrown, not read as "none":
 * a change must not write over what is there.
 */
class SealedVault(
  private val stored: Vault,
  private val key: VaultKey,
  /** The failures of the platform that mean the key is gone for good. */
  private val isKeyGone: (Exception) -> Boolean,
  private val onLost: (Exception) -> Unit,
) : Vault {
  private companion object {
    const val TRANSFORMATION = "AES/GCM/NoPadding"
    const val IV_BYTES = 12
    const val TAG_BITS = 128
  }

  override fun read(): String? {
    val text = stored.read() ?: return null
    val secret = key.existing() ?: return null
    return try {
      val bytes = Base64.getDecoder().decode(text)
      val cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.DECRYPT_MODE, secret, GCMParameterSpec(TAG_BITS, bytes, 0, IV_BYTES))
      String(cipher.doFinal(bytes, IV_BYTES, bytes.size - IV_BYTES), Charsets.UTF_8)
    } catch (error: Exception) {
      if (error !is AEADBadTagException && !isKeyGone(error)) throw error
      onLost(error)
      null
    }
  }

  override fun write(text: String) {
    val sealed = try {
      seal(text, key.existing() ?: key.create())
    } catch (_: Exception) {
      // A key that no longer works is replaced.
      seal(text, key.create())
    }
    stored.write(sealed)
  }

  private fun seal(text: String, secret: SecretKey): String {
    val cipher = Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, secret) }
    return Base64.getEncoder().encodeToString(cipher.iv + cipher.doFinal(text.toByteArray()))
  }
}

/** Which new signing key is kept: one the phone attests with a chain, and that lives in its secure hardware. */
object KeyAcceptance {
  /** `KeyProperties.SECURITY_LEVEL_*`: unknown but secure, trusted environment, StrongBox. */
  private val SECURE_LEVELS = setOf(-1, 1, 2)
  /** Android 12: the key says its level; before, only whether it is inside the hardware. */
  private const val SAYS_LEVEL_FROM = 31

  /** For the log of a refused key: nothing of the key, of the phone or of its certificates. */
  fun refusal(sdk: Int, securityLevel: Int, chainLength: Int): String {
    val level = if (sdk < SAYS_LEVEL_FROM) "unsaid" else securityLevel.toString()
    return "key not hardware-backed: security level $level, chain $chainLength"
  }

  fun isInHardware(sdk: Int, isInsideSecureHardware: Boolean, securityLevel: Int): Boolean =
    if (sdk < SAYS_LEVEL_FROM) isInsideSecureHardware else securityLevel in SECURE_LEVELS

  fun accepts(chainLength: Int, isInHardware: Boolean): Boolean = chainLength >= 2 && isInHardware
}
