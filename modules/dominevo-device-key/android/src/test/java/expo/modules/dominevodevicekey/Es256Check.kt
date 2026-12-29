package expo.modules.dominevodevicekey

import java.math.BigInteger
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.Base64
import kotlin.system.exitProcess

/**
 * The checks of `Es256.kt` on a plain JVM: no Gradle, no test library. `scripts/es256-jvm/check.mjs` compiles and runs
 * them. The arguments are the vectors, three values each: name, `valid` or `invalid`, `key.signature.message`.
 */
private var failures = 0
private var checks = 0

private fun expect(name: String, expected: Any?, actual: Any?) {
  checks += 1
  if (expected == actual) return
  failures += 1
  System.err.println("FAIL $name: expected $expected, got $actual")
}

private fun hex(bytes: ByteArray?): String? = bytes?.joinToString("") { "%02x".format(it) }

private fun fromHex(text: String): ByteArray = text.chunked(2).map { it.toInt(16).toByte() }.toByteArray()

private fun keyPair(curve: String): KeyPair =
  KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec(curve)) }.generateKeyPair()

private fun sign(pair: KeyPair, message: ByteArray): ByteArray =
  Signature.getInstance("SHA256withECDSAinP1363Format").run {
    initSign(pair.private)
    update(message)
    sign()
  }

/** 32 bytes that end in `tail`. */
private fun half(tail: String): String = tail.padStart(64, '0')

private fun checkDer() {
  fun der(r: String, s: String): String? = hex(Es256.derSignature(fromHex(r + s)))
  val top = "80".padEnd(64, '0')
  val order = "ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551"
  val last = "ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632550"
  expect("one byte each", "3006020101020102", der(half("01"), half("02")))
  expect("a zero before a high bit", "300802020080020200ff", der(half("80"), half("ff")))
  expect("the zeros in the middle stay", "30080202010002020200", der(half("0100"), half("0200")))
  expect("the longest", "3046022100${top}022100$last", der(top, last))
  expect("r is zero", null, der(half(""), half("01")))
  expect("s is zero", null, der(half("01"), half("")))
  expect("r is the order", null, der(order, half("01")))
  expect("s is the order", null, der(half("01"), order))
  expect("both are too large", null, der("ff".repeat(32), "ff".repeat(32)))
  for (length in listOf(0, 63, 65, 72)) {
    expect("$length bytes", null, hex(Es256.derSignature(ByteArray(length) { 1 })))
  }
}

private fun checkVerify() {
  val pair = keyPair("secp256r1")
  val spki = pair.public.encoded
  val message = "a text".toByteArray()
  val good = sign(pair, message)
  fun outcome(key: ByteArray = spki, signature: ByteArray = good, text: ByteArray = message): String =
    Es256.verify(key, signature, text).word

  // Halves with a leading zero or a high bit come by chance: enough rounds meet both.
  repeat(600) { round ->
    val text = "text $round".toByteArray()
    expect("round $round", "valid", outcome(signature = sign(pair, text), text = text))
  }
  val order = BigInteger("ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551", 16)
  val other = (order - BigInteger(1, good.copyOfRange(32, 64))).toString(16).padStart(64, '0')
  expect("the other s", "valid", outcome(signature = good.copyOf(32) + fromHex(other)))
  expect("an empty text", "valid", outcome(signature = sign(pair, ByteArray(0)), text = ByteArray(0)))
  expect("another text", "invalid", outcome(text = "another".toByteArray()))
  expect("another key", "invalid", outcome(key = keyPair("secp256r1").public.encoded))
  expect("zero", "invalid", outcome(signature = ByteArray(64)))
  for (length in listOf(0, 63, 65, 1_000_000)) {
    expect("a signature of $length bytes", "invalid", outcome(signature = good.copyOf(length)))
  }
  val longest = ByteArray(Es256.MAX_MESSAGE_LENGTH)
  val longer = ByteArray(Es256.MAX_MESSAGE_LENGTH + 1)
  expect("the longest text", "valid", outcome(signature = sign(pair, longest), text = longest))
  expect("a longer text", "invalid", outcome(signature = sign(pair, longer), text = longer))

  fun changed(index: Int, value: Int): ByteArray = spki.copyOf().also { it[index] = value.toByte() }
  val unusable = mapOf(
    "nothing" to ByteArray(0),
    "one byte less" to spki.copyOf(90),
    "one byte more" to spki.copyOf(92),
    "another curve of the same length" to changed(22, 0x08),
    "a compressed point" to changed(26, 0x02),
    "the bare point" to spki.copyOfRange(26, 91),
    "a point that is not on the curve" to changed(90, spki[90].toInt() xor 1),
    "the point zero" to spki.copyOf(27) + ByteArray(64),
    "coordinates that are too large" to spki.copyOf(27) + ByteArray(64) { -1 },
    "a P-384 key" to keyPair("secp384r1").public.encoded,
    "text" to ByteArray(91) { 0x41 },
    "a megabyte" to ByteArray(1_000_000),
  )
  for ((name, key) in unusable) expect(name, "unusable-key", outcome(key = key))
}

private fun checkVectors(arguments: List<String>) {
  for ((name, expected, value) in arguments.chunked(3)) {
    val (key, signature, message) = value.split(".").map { Base64.getUrlDecoder().decode(it) }
    expect(name, expected, Es256.verify(key, signature, message).word)
  }
}

fun main(arguments: Array<String>) {
  checkDer()
  checkVerify()
  checkVectors(arguments.toList())
  println("$checks checks, ${arguments.size / 3} of them vectors, $failures failed")
  if (failures > 0) exitProcess(1)
}
