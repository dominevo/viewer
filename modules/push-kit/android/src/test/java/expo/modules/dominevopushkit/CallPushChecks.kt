package expo.modules.dominevopushkit

import expo.modules.dominevolivecall.CallLiveVerb
import expo.modules.dominevolivecall.DoorbellRing
import expo.modules.dominevolivecall.HubHttpRequest
import expo.modules.dominevolivecall.HubSend
import expo.modules.dominevolivecall.Json
import expo.modules.dominevolivecall.PassOutcome
import expo.modules.dominevopushkit.callpush.CallPushReason
import expo.modules.dominevopushkit.callpush.VaultKey
import expo.modules.dominevopushkit.callpush.SilenceMarks
import expo.modules.dominevopushkit.callpush.SealedVault
import expo.modules.dominevopushkit.callpush.PushTiming
import expo.modules.dominevopushkit.callpush.PushFlow
import expo.modules.dominevopushkit.callpush.KeyAcceptance
import expo.modules.dominevopushkit.callpush.FailureNoticeRule
import expo.modules.dominevopushkit.callpush.FileVault
import expo.modules.dominevopushkit.callpush.CancelRule
import expo.modules.dominevopushkit.callpush.CallPushRegistrar
import expo.modules.dominevopushkit.callpush.CallPushStore
import expo.modules.dominevopushkit.callpush.Envelope
import expo.modules.dominevopushkit.callpush.HubCredential
import expo.modules.dominevopushkit.callpush.InboxAction
import expo.modules.dominevopushkit.callpush.RegisterInput
import expo.modules.dominevopushkit.callpush.RingInbox
import expo.modules.dominevopushkit.callpush.SealingKey
import expo.modules.dominevopushkit.callpush.SigningKeys
import expo.modules.dominevopushkit.callpush.StoredCallLive
import expo.modules.dominevopushkit.callpush.Vault
import java.io.File
import java.math.BigInteger
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.interfaces.RSAPublicKey
import java.security.spec.MGF1ParameterSpec
import java.security.spec.PKCS8EncodedKeySpec
import java.security.spec.RSAPublicKeySpec
import java.security.spec.X509EncodedKeySpec
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.OAEPParameterSpec
import javax.crypto.spec.PSource
import javax.crypto.spec.SecretKeySpec
import kotlin.system.exitProcess

/**
 * The checks of the call pushes on a plain JVM, with no test library, as for `live-call`. The argument is the folder of
 * the iPhone's vectors.
 */
private var failures = 0
private var checks = 0

private fun expect(name: String, expected: Any?, actual: Any?) {
  checks += 1
  if (expected == actual) return
  failures += 1
  System.err.println("FAIL $name: expected ${expected.toString().take(200)}, got ${actual.toString().take(200)}")
}

private fun test(name: String, run: () -> Unit) {
  val before = failures
  try {
    run()
  } catch (error: Throwable) {
    failures += 1
    System.err.println("FAIL $name: $error")
  }
  if (failures > before) System.err.println("  in: $name")
}

private const val NOW = 1_800_000_000_000L
private const val RELAY = "https://relay.example.com"

private class Memory(var text: String? = null) : Vault {
  var writes = 0
  override fun read() = text
  override fun write(text: String) {
    writes += 1
    this.text = text
  }
}

private class FakeKeys : SigningKeys {
  val held = mutableSetOf<String>()
  var canAttest = true
  val signed = mutableListOf<String>()
  override fun create(alias: String, challenge: ByteArray) =
    if (canAttest) listOf(challenge, byteArrayOf(2)).also { held.add(alias) } else null
  override fun sign(alias: String, data: ByteArray) =
    if (alias in held) byteArrayOf(1).also { signed.add(data.toString(Charsets.UTF_8)) } else null
  override fun delete(alias: String) {
    held.remove(alias)
  }
}

/** A relay: what it was asked, and what it answers. `null` for a route: no answer. */
private class FakeRelay : HubSend {
  val asked = mutableListOf<HubHttpRequest>()
  var challenge: Pair<Int?, String> = 200 to """{"challenge":"c1"}"""
  var register: Pair<Int?, String>? = null
  var patch: Pair<Int?, String> = 200 to "{}"
  var revoke: Pair<Int?, String> = 204 to ""
  private var rows = 0

  override fun send(request: HubHttpRequest, answered: (Int?, ByteArray) -> Unit) {
    asked.add(request)
    val (status, body) = when {
      request.url.endsWith("/challenge") -> challenge
      request.method == "POST" -> register ?: run {
        rows += 1
        201 to """{"relayDeviceId":"row$rows","sendCredential":"send$rows"}"""
      }
      request.method == "PATCH" -> patch
      else -> revoke
    }
    answered(status, body.toByteArray())
  }

  fun routes() = asked.map { "${it.method} ${it.url.removePrefix("$RELAY/api/v1/relay")}" }
}

private class Phone(val vault: Memory = Memory(), val seen: Memory = Memory()) {
  val keys = FakeKeys()
  val relay = FakeRelay()
  val muted = Memory()
  val marks get() = SilenceMarks(muted)
  var now = NOW
  var aliases = 0
  val store get() = CallPushStore(vault)
  /** A new one each time: a process that was killed starts from what is stored. */
  val registrar get() = CallPushRegistrar(store, keys, relay, marks) { "alias${++aliases}" }
  val inbox get() = RingInbox(store, marks, seen) { now }

  fun register(hubKey: String = "home") =
    registrar.register(RegisterInput(hubKey, "hub-$hubKey", "com.example.app", RELAY, "1.0"), "token1")

  fun signIn(hubKey: String = "home"): SealingKey {
    val made = checkNotNull(register(hubKey).registered)
    registrar.confirm(hubKey, made.relayDeviceId, HubCredential("https://$hubKey.example.com", "cred-$hubKey", NOW + 1000_000))
    return checkNotNull(store.read().hubs[hubKey]).sealing
  }
}

/** Seals as the hub does (WebCrypto: OAEP with SHA-256 for both hashes). */
private fun seal(plain: String, to: SealingKey): Map<String, String> {
  val jwk = Json.parse(to.jwk)!!.value as Map<*, *>
  fun number(name: String) = BigInteger(1, Base64.getUrlDecoder().decode(jwk[name] as String))
  val public = KeyFactory.getInstance("RSA").generatePublic(RSAPublicKeySpec(number("n"), number("e")))
  val aes = ByteArray(32) { it.toByte() }
  val nonce = ByteArray(12) { 7 }
  val gcm = Cipher.getInstance("AES/GCM/NoPadding")
  gcm.init(Cipher.ENCRYPT_MODE, SecretKeySpec(aes, "AES"), GCMParameterSpec(128, nonce))
  val out = gcm.doFinal(plain.toByteArray())
  val wrap = Cipher.getInstance("RSA/ECB/OAEPPadding")
  wrap.init(Cipher.ENCRYPT_MODE, public, OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA256, PSource.PSpecified.DEFAULT))
  fun b64(bytes: ByteArray) = Base64.getEncoder().encodeToString(bytes)
  val json = """{"k":"${b64(wrap.doFinal(aes))}","i":"${b64(nonce)}","p":"${b64(out.copyOfRange(0, out.size - 16))}",""" +
    """"t":"${b64(out.copyOfRange(out.size - 16, out.size))}"}"""
  return mapOf("t" to "ring", "e" to b64(json.toByteArray()), "n" to "n1", "f" to to.fingerprint)
}

private fun ring(
  to: SealingKey, cid: String = "c-1", op: String = "ring", exp: Long = NOW + 30_000, extra: String = "",
) = seal("""{"ring":{"v":1,"op":"$op","cid":"$cid","dev":7,"nam":"Door","hub":"h1","exp":$exp$extra}}""", to)

private fun pkcs8(pem: String): ByteArray {
  val der = Base64.getMimeDecoder().decode(pem.lines().filterNot { it.startsWith("-----") }.joinToString(""))
  fun length(size: Int) = if (size < 128) byteArrayOf(size.toByte()) else byteArrayOf(0x82.toByte(), (size shr 8).toByte(), size.toByte())
  fun tag(tag: Int, body: ByteArray) = byteArrayOf(tag.toByte()) + length(body.size) + body
  val rsa = byteArrayOf(6, 9, 0x2a, 0x86.toByte(), 0x48, 0x86.toByte(), 0xf7.toByte(), 0x0d, 1, 1, 1, 5, 0)
  return tag(0x30, byteArrayOf(2, 1, 0) + tag(0x30, rsa) + tag(4, der))
}

private fun fields(folder: String, name: String) = Json.parse(File(folder, name).readText())!!.value as Map<*, *>

fun main(args: Array<String>) {
  val folder = args[0]

  test("the iPhone's sealed vector opens, and its key gives the same JWK fingerprint") {
    val key = fields(folder, "TEST-ONLY-keypair-phone.json")
    val private = KeyFactory.getInstance("RSA").generatePrivate(PKCS8EncodedKeySpec(pkcs8(key["privateKey"] as String)))
    val crt = private as java.security.interfaces.RSAPrivateCrtKey
    val public = KeyFactory.getInstance("RSA")
      .generatePublic(RSAPublicKeySpec(crt.modulus, crt.publicExponent)) as RSAPublicKey
    val made = SealingKey.of(public, private.encoded)
    expect("fingerprint", key["keyFingerprint"], made.fingerprint)
    expect("jwk", Json.parse(key["publicKeyJwk"] as String)!!.value, Json.parse(made.jwk)!!.value)
    val vector = fields(folder, "vector-phone-hub-sealed.json")
    val sealed = (vector["userInfo"] as Map<*, *>)["e"] as String
    val opened = Envelope.open(sealed, private)
    expect("plaintext", vector["plaintext"], opened?.let { Json.parse(it.toString(Charsets.UTF_8))!!.value })
    expect("another key", null, Envelope.open(sealed, SealingKey.generate().privateKey()))
  }

  test("a registration: the key commits to the canonical string, and the hub gets what it seals for") {
    val phone = Phone()
    val made = checkNotNull(phone.register().registered)
    expect("routes", listOf("POST /challenge", "POST /devices"), phone.relay.routes())
    val body = Json.parse(phone.relay.asked[1].body!!.toString(Charsets.UTF_8))!!.value as Map<*, *>
    val hash = MessageDigest.getInstance("SHA-256").digest("v1|register|c1|com.example.app|hub-home|token1".toByteArray())
    expect("challenge of the key", Base64.getEncoder().encodeToString(hash), (body["attestation"] as List<*>)[0])
    expect("platform", "android", body["platform"])
    expect("given", "row1" to "send1", made.relayDeviceId to made.sendCredential)
  }

  test("a ring rings, and a ring twice rings once") {
    val phone = Phone()
    val key = phone.signIn()
    val first = phone.inbox.receive(ring(key))
    expect("rung", "home", (first as? InboxAction.Ring)?.hubKey)
    expect("again", InboxAction.Drop("duplicate"), phone.inbox.receive(ring(key)))
  }

  test("a cancel before its ring: the ring is not shown") {
    val phone = Phone()
    val key = phone.signIn()
    expect("cancel", InboxAction.Cancel("c-1", 7, false), phone.inbox.receive(ring(key, op = "cancel")))
    expect("ring", InboxAction.Drop("cancelled-before-ring"), phone.inbox.receive(ring(key)))
  }

  test("with nothing but the phone's clock, a ring is over only past the bounded skew") {
    val phone = Phone()
    val key = phone.signIn()
    phone.now = NOW + 30_000 + 60_000
    val near = phone.inbox.receive(ring(key, "c-near"))
    expect("a clock a minute ahead still rings", phone.now + 30_000, (near as? InboxAction.Ring)?.ring?.expiresAtMs)
    phone.now = NOW + 30_000 + 120_000
    expect("really old", InboxAction.Drop("expired"), phone.inbox.receive(ring(key, "c-old")))
  }

  test("the phone's clock does not drop a ring FCM has just handed over") {
    val sent = PushTiming(NOW, 30)
    for (off in listOf(-3_600_000L, -40_000L, 40_000L, 3_600_000L)) {
      val phone = Phone()
      val key = phone.signIn()
      phone.now = NOW + off
      val rung = phone.inbox.receive(ring(key), sent) as? InboxAction.Ring
      expect("rings, clock off by $off", phone.now + 30_000, rung?.ring?.expiresAtMs)
    }
    val phone = Phone()
    val key = phone.signIn()
    phone.now = NOW + 10_000
    val late = phone.inbox.receive(ring(key), sent) as? InboxAction.Ring
    expect("a clock that agrees shortens the ring", NOW + 30_000, late?.ring?.expiresAtMs)
    expect("sent after its end", InboxAction.Drop("expired"), phone.inbox.receive(ring(key, "c-2"), PushTiming(NOW + 40_000, 30)))
    phone.now = NOW + 3_600_000
    expect("a ttl that bounds nothing", InboxAction.Drop("expired"), phone.inbox.receive(ring(key, "c-3"), PushTiming(NOW, 2_419_200)))
    expect("a late cancel is taken", InboxAction.Cancel("c-4", 7, false), phone.inbox.receive(ring(key, "c-4", "cancel")))
  }

  test("switched off: no ring at once, while a registration still waits for the relay") {
    val phone = Phone()
    val key = phone.signIn()
    val held = java.util.concurrent.CountDownLatch(1)
    val reached = java.util.concurrent.CountDownLatch(1)
    val slow = HubSend { request, answered ->
      reached.countDown()
      held.await()
      answered(null, ByteArray(0))
    }
    val busy = CallPushRegistrar(phone.store, phone.keys, slow, phone.marks) { "slow" }
    val waiting = kotlin.concurrent.thread { busy.register(RegisterInput("office", null, "a", RELAY, null), "token1") }
    reached.await()
    phone.marks.mute(null)
    expect("muted", InboxAction.Drop("switched-off"), phone.inbox.receive(ring(key, "c-off")))
    held.countDown()
    waiting.join()
  }

  test("a mark stays against a confirmation asked before it, and goes with one asked after") {
    val phone = Phone()
    val made = checkNotNull(phone.register().registered)
    val key = checkNotNull(phone.store.read().hubs["home"]).sealing
    val before = phone.marks.stamp()
    phone.marks.mute("home")
    phone.registrar.confirm("home", made.relayDeviceId, null, before)
    expect("asked before", InboxAction.Drop("switched-off"), phone.inbox.receive(ring(key, "c-1")))
    phone.registrar.confirm("home", made.relayDeviceId, null)
    expect("asked after", "home", (phone.inbox.receive(ring(key, "c-2")) as? InboxAction.Ring)?.hubKey)
    phone.marks.mute("office")
    expect("another hub's mark", "home", (phone.inbox.receive(ring(key, "c-3")) as? InboxAction.Ring)?.hubKey)
  }

  test("sixty-four call ids are remembered, no more") {
    val phone = Phone()
    val key = phone.signIn()
    for (n in 1..64) phone.inbox.receive(ring(key, "c-$n"))
    expect("the first is still known", InboxAction.Drop("duplicate"), phone.inbox.receive(ring(key, "c-1")))
    phone.inbox.receive(ring(key, "c-65"))
    expect("kept", 64, phone.seen.text!!.lines().size)
    expect("the oldest is forgotten", "home", (phone.inbox.receive(ring(key, "c-1")) as? InboxAction.Ring)?.hubKey)
  }

  test("a ring or a cancel is handed over at once; the relay is for later") {
    val order = mutableListOf<String>()
    val queued = mutableListOf<() -> Unit>()
    var next: InboxAction = InboxAction.Cancel("c-1", 7, false)
    val flow = PushFlow(
      receive = { _, _ -> next }, deliver = { order.add("deliver ${it.javaClass.simpleName}") },
      dropped = { order.add("drop $it") }, later = { queued.add(it) }, giveToken = { order.add("token") },
    )
    flow.handle(emptyMap(), PushTiming())
    expect("the token waits", listOf("deliver Cancel"), order)
    queued.forEach { it() }
    next = InboxAction.Drop("expired")
    flow.handle(emptyMap(), PushTiming())
    expect("routing", listOf("deliver Cancel", "token", "drop expired"), order)
  }

  test("a late cancel leaves an answered call") {
    expect("ringing", true, CancelRule.endsRing(isAnswered = false, isEnded = false))
    expect("answered", false, CancelRule.endsRing(isAnswered = true, isEnded = false))
    expect("over", false, CancelRule.endsRing(isAnswered = false, isEnded = true))
  }

  test("a sealed state that cannot be opened is none; a passing failure is thrown") {
    fun aes() = javax.crypto.KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
    var current: javax.crypto.SecretKey? = null
    var failure: Exception? = null
    val keys = object : VaultKey {
      override fun existing(): javax.crypto.SecretKey? {
        failure?.let { throw it }
        return current
      }
      override fun create() = aes().also { current = it }
    }
    val kept = Memory()
    val lost = mutableListOf<String>()
    val vault = SealedVault(kept, keys, { it is java.security.InvalidKeyException }) { lost.add("lost") }
    vault.write("state")
    expect("round trip", "state", vault.read())
    current = aes()
    expect("another key", null, vault.read())
    expect("said", listOf("lost"), lost)
    current = null
    expect("no key", null, vault.read())
    failure = java.security.ProviderException("busy")
    expect("thrown", true, runCatching { vault.read() }.isFailure)
  }

  test("a key outside the secure hardware is refused") {
    expect("software, Android 12", false, KeyAcceptance.isInHardware(31, true, 0))
    expect("unknown, Android 12", false, KeyAcceptance.isInHardware(31, true, -2))
    for (level in listOf(-1, 1, 2)) expect("level $level", true, KeyAcceptance.isInHardware(34, false, level))
    expect("outside, Android 11", false, KeyAcceptance.isInHardware(30, false, 1))
    expect("inside, Android 11", true, KeyAcceptance.isInHardware(30, true, 0))
    expect("no chain", false, KeyAcceptance.accepts(1, true))
    expect("software", false, KeyAcceptance.accepts(3, false))
    expect("accepted", true, KeyAcceptance.accepts(2, true))
  }

  test("a refused key is said with its level and its chain length only") {
    expect("Android 12", "key not hardware-backed: security level 0, chain 3", KeyAcceptance.refusal(31, 0, 3))
    expect("before", "key not hardware-backed: security level unsaid, chain 1", KeyAcceptance.refusal(30, 0, 1))
    expect("no chain", "key not hardware-backed: security level 1, chain 0", KeyAcceptance.refusal(34, 1, 0))
  }

  test("a failed call is told only for the hub now on screen, signed in and not silenced") {
    val open = { _: String -> false }
    expect("on screen", true, FailureNoticeRule.mayShow("home", "home", open))
    expect("another server", false, FailureNoticeRule.mayShow("home", "work", open))
    expect("nobody signed in", false, FailureNoticeRule.mayShow("home", null, open))
    expect("a ring that names no hub", false, FailureNoticeRule.mayShow(null, null, open))
    expect("silenced", false, FailureNoticeRule.mayShow("home", "home") { true })
  }

  test("the files of the calls are where they are put") {
    val directory = java.nio.file.Files.createTempDirectory("vault").toFile()
    val inside = File(directory, "calls")
    expect("none", null, FileVault(inside, "state").read())
    FileVault(inside, "state").write("one")
    FileVault(inside, "state").write("two")
    expect("read", "two", FileVault(inside, "state").read())
    expect("files", listOf("state"), inside.list()!!.toList())
    directory.deleteRecursively()
  }

  println("$checks checks, $failures failures")

  test("an unknown op and malformed messages are dropped") {
    val phone = Phone()
    val key = phone.signIn()
    expect("op", InboxAction.Drop("unknown-op"), phone.inbox.receive(ring(key, op = "mute")))
    expect("no e", InboxAction.Drop("malformed"), phone.inbox.receive(mapOf("t" to "ring")))
    expect("no ring", InboxAction.Drop("malformed"), phone.inbox.receive(seal("""{"x":1}""", key)))
  }

  test("a ring of a second hub while the first rings") {
    val phone = Phone()
    val home = phone.signIn("home")
    val office = phone.signIn("office")
    expect("first", "home", (phone.inbox.receive(ring(home, "c-1")) as? InboxAction.Ring)?.hubKey)
    expect("second", "office", (phone.inbox.receive(ring(office, "c-2")) as? InboxAction.Ring)?.hubKey)
  }

  test("a message that names no known key is still opened by the hub that sealed it") {
    val phone = Phone()
    phone.signIn("home")
    val office = phone.signIn("office")
    val unnamed = ring(office) - "f"
    expect("opened", "office", (phone.inbox.receive(unnamed) as? InboxAction.Ring)?.hubKey)
  }

  test("a wrong key opens nothing") {
    val phone = Phone()
    phone.signIn()
    expect("drop", InboxAction.Drop("no-key-opens-it"), phone.inbox.receive(ring(SealingKey.generate())))
  }

  test("data erased: nothing rings, and a registration starts clean") {
    val phone = Phone()
    val key = phone.signIn()
    phone.vault.text = null
    expect("drop", InboxAction.Drop("no-registration"), phone.inbox.receive(ring(key)))
    expect("again", CallPushReason.OK, phone.register().reason)
  }

  test("registration interrupted between relay and hub: no ring, and the second try retires the first") {
    val phone = Phone()
    val made = checkNotNull(phone.register().registered)
    val key = checkNotNull(phone.store.read().hubs["home"]).sealing
    expect("pending does not ring", InboxAction.Drop("no-registration"), phone.inbox.receive(ring(key)))
    phone.relay.asked.clear()
    val second = phone.register()
    expect("first revoked, then anew", listOf("DELETE /devices/row1", "POST /challenge", "POST /devices"), phone.relay.routes())
    expect("second", CallPushReason.OK, second.reason)
    expect("one key alias", setOf("alias2"), phone.keys.held)
    expect("the old id is not taken", false, phone.registrar.confirm("home", made.relayDeviceId, null))
  }

  test("signed out: no ring at once, even with the relay out of reach; revoked later with the stored credential") {
    val phone = Phone()
    val key = phone.signIn()
    phone.keys.held.clear()
    phone.relay.revoke = null to ""
    expect("unreachable", CallPushReason.UNREACHABLE, phone.registrar.revoke("home"))
    expect("no ring", InboxAction.Drop("no-registration"), phone.inbox.receive(ring(key)))
    phone.relay.revoke = 204 to ""
    phone.relay.asked.clear()
    expect("later", CallPushReason.OK, phone.registrar.flush())
    expect("credential", "Bearer send1", phone.relay.asked.single().headers["Authorization"])
    expect("nothing left", 0, phone.store.read().retired.size)
  }

  test("a token changed while the app was killed: given to the relay, or kept for the next chance") {
    val phone = Phone()
    phone.signIn()
    phone.relay.patch = null to ""
    expect("unreachable", CallPushReason.UNREACHABLE, phone.registrar.applyToken("token2"))
    expect("pending", true, phone.registrar.status("home")?.tokenPending)
    phone.relay.patch = 200 to "{}"
    expect("done", CallPushReason.OK, phone.registrar.applyToken("token2"))
    expect("not pending", false, phone.registrar.status("home")?.tokenPending)
    expect("hub to be told", true, phone.registrar.status("home")?.hubUpdateNeeded)
    val body = """{"fcmToken":"token2"}"""
    val hash = MessageDigest.getInstance("SHA-256").digest(body.toByteArray()).joinToString("") { "%02x".format(it) }
    expect("signed", "v1|assert|PATCH|/api/v1/relay/devices/row1|c1|$hash", phone.keys.signed.last())
  }

  test("the signing key invalidated: a new registration is asked for") {
    val phone = Phone()
    phone.signIn()
    phone.keys.held.clear()
    expect("refused", CallPushReason.REFUSED, phone.registrar.applyToken("token2"))
    expect("needs registration", true, phone.registrar.status("home")?.needsRegistration)
  }

  test("a software-level key is refused before the relay is asked to register") {
    val phone = Phone()
    phone.keys.canAttest = false
    expect("reason", CallPushReason.NO_SECURE_HARDWARE, phone.register().reason)
    expect("routes", listOf("POST /challenge"), phone.relay.routes())
  }

  test("what the relay refuses, by name, and no key left behind") {
    val cases = listOf(
      (400 to "{}") to CallPushReason.NOT_SUPPORTED,
      (401 to """{"message":"attestation refused"}""") to CallPushReason.REFUSED,
      (409 to "{}") to CallPushReason.REFUSED,
      (503 to """{"status":"android-not-configured"}""") to CallPushReason.NOT_CONFIGURED,
      (503 to """{"status":"attestation-unavailable"}""") to CallPushReason.UNREACHABLE,
    )
    for ((answer, reason) in cases) {
      val phone = Phone()
      phone.relay.register = answer
      expect("${answer.first} ${answer.second}", reason, phone.register().reason)
      expect("no key", emptySet<String>(), phone.keys.held)
      expect("nothing stored", null, phone.store.read().hubs["home"])
    }
  }

  test("the pass: asked over https with this phone's credential; 403 and 404 reach the call as they are") {
    val phone = Phone()
    phone.signIn()
    val asked = mutableListOf<HubHttpRequest>()
    var answer: Pair<Int, String> = 403 to """{"reason":"no-access"}"""
    val live = StoredCallLive(phone.store, { request, answered ->
      asked.add(request)
      answered(answer.first, answer.second.toByteArray())
    }, { NOW })
    fun outcome(): PassOutcome {
      lateinit var outcome: PassOutcome
      live.ask(CallLiveVerb.GET, DoorbellRing("c-1", 7, "home")) { status, body, at ->
        outcome = PassOutcome.read(status, body, 7, at)
      }
      return outcome
    }
    expect("403", PassOutcome.NoAccess, outcome())
    answer = 404 to """{"reason":"unknown"}"""
    expect("404", PassOutcome.Unknown, outcome())
    expect("request", "GET https://home.example.com/addon/provider-personal-devices/call-live/c-1", "${asked[0].method} ${asked[0].url}")
    expect("bearer", "Bearer cred-home", asked[0].headers["Authorization"])
    for (verb in listOf(CallLiveVerb.ANSWERED, CallLiveVerb.HANG_UP)) live.ask(verb, DoorbellRing("c-1", 7, "home")) { _, _, _ -> }
    expect("verbs", listOf("GET", "GET", "POST", "DELETE"), asked.map { it.method })
    answer = 401 to "{}"
    outcome()
    asked.clear()
    outcome()
    expect("a refused credential is not sent again", 0, asked.size)
  }

  test("a revocation stays owed until the relay says the row is gone, and no more than 16 are kept") {
    for (answer in listOf(503 to """{"status":"android-not-configured"}""", 503 to "{}", 500 to "", 401 to "{}")) {
      val phone = Phone()
      phone.signIn()
      phone.relay.revoke = answer
      phone.registrar.revoke("home")
      expect("owed after ${answer.first}", 1, phone.store.read().retired.size)
      expect("key kept after ${answer.first}", 1, phone.keys.held.size)
    }
    for (status in listOf(200, 404, 410)) {
      val phone = Phone()
      phone.signIn()
      phone.relay.revoke = status to ""
      phone.registrar.revoke("home")
      expect("ended by $status", 0, phone.store.read().retired.size)
    }
    val phone = Phone()
    phone.relay.revoke = null to ""
    repeat(20) {
      phone.signIn()
      phone.registrar.revoke("home")
    }
    expect("bounded", 16, phone.store.read().retired.size)
  }

  test("nothing registered: a revocation writes nothing and asks nobody") {
    val phone = Phone()
    phone.registrar.revoke(null)
    phone.registrar.revoke("home")
    expect("writes", 0, phone.vault.writes)
    expect("asked", emptyList<String>(), phone.relay.routes())
  }

  println("$checks checks, $failures failures")
  exitProcess(if (failures == 0) 0 else 1)
}
