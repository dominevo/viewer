package expo.modules.dominevolivecall

import java.net.Inet6Address
import java.net.InetAddress
import java.net.URI
import java.net.URISyntaxException
import java.net.UnknownHostException

/**
 * The address of a pass handed in by the app's JavaScript. Over `https` any host; over `http` only a name of the home
 * network or an address of a private network or of a private mesh. Read strictly: what two readers could take for two
 * hosts is refused.
 */
object HandedAddress {
  enum class Refusal(val word: String) {
    NOT_AN_ADDRESS("not-an-address"),
    SCHEME("scheme"),
    USER_INFO("user-info"),
    HOST("host"),
    PORT("port"),
  }

  private class Authority(val host: String, val port: String?, val isBracketed: Boolean)

  private const val PORT_MAX = 65535
  private val LABEL = Regex("[a-z0-9-]+")
  private val HEX_NUMBER = Regex("0x[0-9a-f]*")
  private val HOME_SUFFIXES = setOf("local", "lan", "internal")
  private val V6_CHARS = Regex("[0-9a-f.]*:[0-9a-f:.]*")

  /** `null`: taken. */
  fun refusal(text: String): Refusal? {
    val lower = text.lowercase()
    val isSecure = lower.startsWith("https://")
    if (!isSecure && !lower.startsWith("http://")) return Refusal.SCHEME
    if (!text.all { it.code in 0x21..0x7e && it !in "\\%?#" }) return Refusal.NOT_AN_ADDRESS
    val authority = lower.substring(if (isSecure) 8 else 7).substringBefore('/')
    if ('@' in authority) return Refusal.USER_INFO
    val parts = split(authority) ?: return Refusal.HOST
    val port = parts.port
    if (port != null && !isPort(port)) return Refusal.PORT
    val isPrivate = if (parts.isBracketed) isPrivateV6(parts.host) else isPrivateV4(parts.host) || isHomeName(parts.host)
    if (!isSecure && !isPrivate) return Refusal.HOST
    // The system's reading must be of the same host.
    val read = try {
      URI(text).host
    } catch (_: URISyntaxException) {
      null
    }
    val expected = if (parts.isBracketed) "[${parts.host}]" else parts.host
    return if (read?.lowercase() == expected) null else Refusal.NOT_AN_ADDRESS
  }

  private fun split(authority: String): Authority? {
    if (authority.startsWith("[")) {
      val close = authority.indexOf(']')
      if (close < 0) return null
      val host = authority.substring(1, close)
      val rest = authority.substring(close + 1)
      if (host.isEmpty() || !(rest.isEmpty() || rest.startsWith(":"))) return null
      return Authority(host, if (rest.isEmpty()) null else rest.drop(1), true)
    }
    val pieces = authority.split(':')
    if (pieces[0].isEmpty() || pieces.size > 2) return null
    return Authority(pieces[0], pieces.getOrNull(1), false)
  }

  private fun isPort(port: String): Boolean =
    port.isNotEmpty() && port.all { it in '0'..'9' } && port.toIntOrNull()?.let { it in 1..PORT_MAX } == true

  /** Four decimal numbers with no leading zero, in 10/8, 172.16/12, 192.168/16, 169.254/16 or the mesh's 100.64/10. */
  private fun isPrivateV4(host: String): Boolean {
    val pieces = host.split('.')
    val numbers = pieces.mapNotNull { piece -> piece.toIntOrNull()?.takeIf { it in 0..255 && "$it" == piece } }
    if (pieces.size != 4 || numbers.size != 4) return false
    val (first, second) = numbers
    return first == 10 || (first == 192 && second == 168) || (first == 169 && second == 254) ||
      (first == 172 && second in 16..31) || (first == 100 && second in 64..127)
  }

  /** Unique-local (`fc00::/7`, which holds a mesh's) or link-local (`fe80::/10`). */
  private fun isPrivateV6(host: String): Boolean {
    // Only what is written as an address is given to the reader, which would look a name up.
    if (!V6_CHARS.matches(host)) return false
    val address = try {
      InetAddress.getByName(host)
    } catch (_: UnknownHostException) {
      return false
    }
    if (address !is Inet6Address) return false
    val first = address.address[0].toInt() and 0xff
    val second = address.address[1].toInt() and 0xff
    return first and 0xfe == 0xfc || (first == 0xfe && second and 0xc0 == 0x80)
  }

  /**
   * `.local`, `.lan`, `.internal`, a name under `home.arpa`, or one label that is a word: not a number some reader takes
   * for an address, and not this device itself.
   */
  private fun isHomeName(host: String): Boolean {
    val labels = host.split('.')
    if (!labels.all(LABEL::matches)) return false
    if (labels.size == 1) return !HEX_NUMBER.matches(host) && host != "localhost" && host.any { it in 'a'..'z' }
    return labels.last() in HOME_SUFFIXES || (labels.size >= 3 && host.endsWith(".home.arpa"))
  }
}
