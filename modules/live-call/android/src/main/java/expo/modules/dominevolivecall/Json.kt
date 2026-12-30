package expo.modules.dominevolivecall

/**
 * Reads JSON as the standard writes it, and nothing that only looks like it: the reader of the platform takes single
 * quotes, names without quotes and text behind the end. A value is a `Map`, `List`, `String`, `Double`, `Boolean` or
 * `null`.
 */
internal class Json private constructor(private val text: String) {
  /** `value` may be `null`, which is a value too. */
  class Parsed(val value: Any?)

  private class NotJson : Exception()

  private var at = 0

  companion object {
    private val NUMBER = Regex("-?(0|[1-9][0-9]*)(\\.[0-9]+)?([eE][+-]?[0-9]+)?")
    private val WORDS = mapOf("true" to true, "false" to false, "null" to null)
    private val ESCAPES = mapOf(
      '"' to '"', '\\' to '\\', '/' to '/', 'b' to '\b', 'f' to '\u000c', 'n' to '\n', 'r' to '\r', 't' to '\t',
    )

    fun parse(text: String): Parsed? = try {
      Json(text).run {
        val value = value(0)
        space()
        if (at == text.length) Parsed(value) else null
      }
    } catch (_: NotJson) {
      null
    }

    fun quoted(text: String): String = text.asIterable().joinToString("", "\"", "\"") { char ->
      when {
        char == '"' || char == '\\' -> "\\$char"
        char < ' ' -> "\\u%04x".format(char.code)
        else -> char.toString()
      }
    }
  }

  private fun value(depth: Int): Any? {
    space()
    return when (peek()) {
      '{' -> members(opened(depth))
      '[' -> items(opened(depth))
      '"' -> string()
      else -> word()
    }
  }

  private fun members(depth: Int): Map<String, Any?> {
    val members = mutableMapOf<String, Any?>()
    listed('}') {
      if (peek() != '"') throw NotJson()
      val name = string()
      space()
      take(':')
      members[name] = value(depth)
    }
    return members
  }

  private fun items(depth: Int): List<Any?> = mutableListOf<Any?>().also { listed(']') { it.add(value(depth)) } }

  /** How deep the inside of one more array or object is. */
  private fun opened(depth: Int): Int = if (depth < LiveProtocol.TEXT_MAX_DEPTH) depth + 1 else throw NotJson()

  private fun listed(end: Char, one: () -> Unit) {
    at += 1
    space()
    if (peek() == end) {
      at += 1
      return
    }
    while (true) {
      space()
      one()
      space()
      if (peek() == end) break
      take(',')
    }
    at += 1
  }

  private fun string(): String {
    take('"')
    val string = StringBuilder()
    while (true) {
      val char = peek()
      at += 1
      when {
        char == '"' -> return string.toString()
        char < ' ' -> throw NotJson()
        char == '\\' -> string.append(escaped())
        else -> string.append(char)
      }
    }
  }

  private fun escaped(): Char {
    val char = peek()
    at += 1
    if (char != 'u') return ESCAPES[char] ?: throw NotJson()
    if (at + 4 > text.length) throw NotJson()
    val digits = text.substring(at, at + 4)
    if (digits.any { it !in '0'..'9' && it !in 'a'..'f' && it !in 'A'..'F' }) throw NotJson()
    at += 4
    return digits.toInt(16).toChar()
  }

  private fun word(): Any? {
    for ((word, value) in WORDS) {
      if (text.startsWith(word, at)) {
        at += word.length
        return value
      }
    }
    val number = NUMBER.find(text, at)?.takeIf { it.range.first == at } ?: throw NotJson()
    at += number.value.length
    return number.value.toDouble()
  }

  private fun peek(): Char = if (at < text.length) text[at] else throw NotJson()

  private fun take(char: Char) {
    if (peek() != char) throw NotJson()
    at += 1
  }

  private fun space() {
    while (at < text.length && text[at] in " \t\r\n") at += 1
  }
}

/** The fields of a message, each read by the rule of the protocol. `null`: not there, or not what it must be. */
internal class JsonFields(private val fields: Map<*, *>) {
  private companion object {
    const val COUNTER_MAX = 0xffff_ffffL
    const val WORD_MAX_CHARS = 64
    const val WORDS_MAX = 32
    /** From here on a `Double` has gaps between the whole numbers. */
    const val WHOLE_MAX = 9.007199254740992E15
  }

  val stream: Int? get() = whole("stream", from = 1)?.takeIf { it <= 0xffff }?.toInt()

  fun inner(name: String): JsonFields? = (fields[name] as? Map<*, *>)?.let(::JsonFields)

  fun whole(name: String, from: Long): Long? {
    val number = fields[name] as? Double ?: return null
    if (number > WHOLE_MAX || number < from || number % 1.0 != 0.0) return null
    return number.toLong()
  }

  fun counter(name: String): Long? = whole(name, from = 0)?.takeIf { it <= COUNTER_MAX }

  fun flag(name: String): Boolean? = fields[name] as? Boolean

  fun text(name: String, max: Int): String? = (fields[name] as? String)?.takeIf { it.isNotEmpty() && it.length <= max }

  /** One of `known`, or `other`. */
  fun word(name: String, known: Set<String>): String? =
    text(name, WORD_MAX_CHARS)?.let { if (it in known) it else "other" }

  fun isNull(name: String): Boolean = name in fields && fields[name] == null

  fun words(name: String): List<String>? {
    val list = (fields[name] as? List<*>)?.takeIf { it.size <= WORDS_MAX } ?: return null
    return list.filterIsInstance<String>().filter { it.isNotEmpty() && it.length <= WORD_MAX_CHARS }
      .takeIf { it.size == list.size }
  }
}
