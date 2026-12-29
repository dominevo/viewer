package expo.modules.dominevodevicekey

import java.math.BigInteger
import java.security.InvalidKeyException
import java.security.KeyFactory
import java.security.PublicKey
import java.security.Signature
import java.security.SignatureException
import java.security.spec.InvalidKeySpecException
import java.security.spec.X509EncodedKeySpec

/** The check of an ES256 signature: ECDSA on P-256 with SHA-256. No Android class here, so that it runs on any JVM. */
internal object Es256 {
  enum class Outcome(val word: String) {
    VALID("valid"),
    INVALID("invalid"),

    /** Not a P-256 public key in the one form taken here: this says nothing about the signature. */
    UNUSABLE_KEY("unusable-key"),
  }

  /** Bytes. The texts signed here have a few hundred. */
  const val MAX_MESSAGE_LENGTH = 4_096

  private const val HALF = 32
  private const val SIGNATURE_LENGTH = 2 * HALF

  /** `SEQUENCE { SEQUENCE { id-ecPublicKey, prime256v1 }, BIT STRING { 04 …`: the uncompressed point follows. */
  private val SPKI_PREFIX = bytes("3059301306072a8648ce3d020106082a8648ce3d03010703420004")
  private val SPKI_LENGTH = SPKI_PREFIX.size + 2 * HALF

  /** P-256: `y² = x³ - 3x + b` modulo `p`, and the order of its base point. */
  private val P = BigInteger("ffffffff00000001000000000000000000000000ffffffffffffffffffffffff", 16)
  private val B = BigInteger("5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b", 16)
  private val ORDER = BigInteger("ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551", 16)

  private const val SEQUENCE: Byte = 0x30
  private const val INTEGER: Byte = 0x02

  /**
   * [publicKeySpki]: SubjectPublicKeyInfo, DER, with an uncompressed point. [signature]: `r || s`, 64 bytes; an `s` in
   * the upper half of its range is taken. [message]: the text itself, not its hash; one over the limit is `INVALID`,
   * whoever signed it. Throws only when the device has no ECDSA at all.
   */
  fun verify(publicKeySpki: ByteArray, signature: ByteArray, message: ByteArray): Outcome {
    if (!isP256(publicKeySpki)) return Outcome.UNUSABLE_KEY
    if (message.size > MAX_MESSAGE_LENGTH) return Outcome.INVALID
    val der = derSignature(signature) ?: return Outcome.INVALID
    return try {
      val key: PublicKey = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(publicKeySpki))
      val verifier = Signature.getInstance("SHA256withECDSA")
      verifier.initVerify(key)
      verifier.update(message)
      if (verifier.verify(der)) Outcome.VALID else Outcome.INVALID
    } catch (e: InvalidKeySpecException) {
      Outcome.UNUSABLE_KEY
    } catch (e: InvalidKeyException) {
      Outcome.UNUSABLE_KEY
    } catch (e: SignatureException) {
      Outcome.INVALID
    }
  }

  /**
   * `r || s` as the platform takes it, `SEQUENCE { INTEGER r, INTEGER s }`; `null` unless it has 64 bytes with both
   * halves between 1 and the order of the curve: not every provider looks.
   */
  fun derSignature(signature: ByteArray): ByteArray? {
    if (signature.size != SIGNATURE_LENGTH) return null
    val r = number(signature, 0)
    val s = number(signature, HALF)
    if (!isScalar(r) || !isScalar(s)) return null
    val body = derInteger(r) + derInteger(s)
    // At most 70 bytes: one byte holds the length.
    return byteArrayOf(SEQUENCE, body.size.toByte()) + body
  }

  /** `toByteArray` is the shortest form in two's complement: what DER asks for. */
  private fun derInteger(value: BigInteger): ByteArray {
    val content = value.toByteArray()
    return byteArrayOf(INTEGER, content.size.toByte()) + content
  }

  private fun isScalar(value: BigInteger): Boolean = value.signum() > 0 && value < ORDER

  /** The whole frame and the point: a provider may take other curves, and a point beside the curve. */
  private fun isP256(spki: ByteArray): Boolean {
    if (spki.size != SPKI_LENGTH || SPKI_PREFIX.indices.any { spki[it] != SPKI_PREFIX[it] }) return false
    val x = number(spki, SPKI_PREFIX.size)
    val y = number(spki, SPKI_PREFIX.size + HALF)
    if (x >= P || y >= P) return false
    val three = BigInteger.valueOf(3)
    return y.multiply(y).mod(P) == x.multiply(x).subtract(three).multiply(x).add(B).mod(P)
  }

  private fun number(bytes: ByteArray, from: Int): BigInteger = BigInteger(1, bytes.copyOfRange(from, from + HALF))

  private fun bytes(hex: String): ByteArray = hex.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
}
