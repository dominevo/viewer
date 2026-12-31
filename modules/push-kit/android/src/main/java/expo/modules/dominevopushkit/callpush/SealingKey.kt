package expo.modules.dominevopushkit.callpush

import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.interfaces.RSAPublicKey
import java.security.spec.MGF1ParameterSpec
import java.security.spec.PKCS8EncodedKeySpec
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.OAEPParameterSpec
import javax.crypto.spec.PSource
import javax.crypto.spec.SecretKeySpec
import expo.modules.dominevolivecall.Json

/**
 * The key a hub seals its rings for. It is made in software, so that OAEP with MGF1-SHA256 works on every Android; its
 * private half is only ever stored inside the encrypted state. Prints nothing.
 */
class SealingKey(val jwk: String, val fingerprint: String, val pkcs8: ByteArray) {
  fun privateKey(): PrivateKey = KeyFactory.getInstance("RSA").generatePrivate(PKCS8EncodedKeySpec(pkcs8))

  companion object {
    fun generate(): SealingKey {
      val pair = KeyPairGenerator.getInstance("RSA").apply { initialize(2048) }.generateKeyPair()
      return of(pair.public as RSAPublicKey, pair.private.encoded)
    }

    /** The same JWK and fingerprint as the iPhone's: `base64url(SHA256(n || e))`. */
    fun of(public: RSAPublicKey, pkcs8: ByteArray): SealingKey {
      val n = unsigned(public.modulus)
      val e = unsigned(public.publicExponent)
      val jwk = """{"alg":"RSA-OAEP-256","e":"${url(e)}","ext":true,"kty":"RSA","n":"${url(n)}"}"""
      return SealingKey(jwk, url(MessageDigest.getInstance("SHA-256").digest(n + e)), pkcs8)
    }

    private fun unsigned(value: BigInteger): ByteArray {
      val bytes = value.toByteArray()
      return if (bytes.size > 1 && bytes[0] == 0.toByte()) bytes.copyOfRange(1, bytes.size) else bytes
    }

    private fun url(bytes: ByteArray) = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
  }
}

/** The sealed form of the hub: `base64(JSON{ k, i, p, t })`, AES-GCM under a key wrapped with RSA-OAEP-256. */
object Envelope {
  private const val NONCE_BYTES = 12
  private const val TAG_BYTES = 16
  private val KEY_BYTES = setOf(16, 24, 32)

  /** `null`: not an envelope, or not for this key, or altered. */
  fun open(sealed: String, key: PrivateKey): ByteArray? = try {
    val fields = Json.parse(String(decode(sealed), Charsets.UTF_8))?.value as? Map<*, *>
    val parts = listOf("k", "i", "p", "t").map { decode(fields?.get(it) as String) }
    val (wrapped, nonce, text, tag) = parts
    check(nonce.size == NONCE_BYTES && tag.size == TAG_BYTES)
    // Both hashes are named: the platform's default for MGF1 is SHA-1.
    val oaep = OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA256, PSource.PSpecified.DEFAULT)
    val unwrap = Cipher.getInstance("RSA/ECB/OAEPPadding").apply { init(Cipher.DECRYPT_MODE, key, oaep) }
    val aes = unwrap.doFinal(wrapped)
    check(aes.size in KEY_BYTES)
    val gcm = Cipher.getInstance("AES/GCM/NoPadding")
    gcm.init(Cipher.DECRYPT_MODE, SecretKeySpec(aes, "AES"), GCMParameterSpec(TAG_BYTES * 8, nonce))
    gcm.doFinal(text + tag)
  } catch (_: Exception) {
    null
  }

  private fun decode(text: String): ByteArray =
    Base64.getDecoder().decode(text.trim().replace('-', '+').replace('_', '/'))
}
