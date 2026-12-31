package expo.modules.dominevopushkit.callpush

/**
 * The person switched the calls off or signed out: read before any ring is shown, written at once, whatever the
 * registrar is busy with. A registration confirmed afterwards rings again; one that was asked for before the mark does
 * not take it away. It waits for nothing but the file.
 */
class SilenceMarks(private val vault: Vault) {
  private companion object {
    const val EVERY = "*"
    const val SEQUENCE = "#"
  }

  /** `null`: every hub. */
  @Synchronized
  fun mute(hubKey: String?) {
    val marks = read()
    val next = (marks[SEQUENCE] ?: 0) + 1
    write(marks + (SEQUENCE to next) + (muteOf(hubKey ?: EVERY) to next))
  }

  /** What to give `open` later: the marks made after this call stay. */
  @Synchronized
  fun stamp(): Long = read()[SEQUENCE] ?: 0

  @Synchronized
  fun open(hubKey: String, stamp: Long) = write(read() + (openOf(hubKey) to stamp))

  @Synchronized
  fun isMuted(hubKey: String): Boolean {
    val marks = read()
    return maxOf(marks[muteOf(hubKey)] ?: 0, marks[muteOf(EVERY)] ?: 0) > (marks[openOf(hubKey)] ?: 0)
  }

  private fun muteOf(key: String) = "m $key"
  private fun openOf(key: String) = "o $key"

  private fun read(): Map<String, Long> = vault.read()?.split('\n').orEmpty().mapNotNull { line ->
    val at = line.lastIndexOf(' ')
    val value = if (at < 0) null else line.substring(at + 1).toLongOrNull()
    if (value == null) null else line.substring(0, at) to value
  }.toMap()

  private fun write(marks: Map<String, Long>) = vault.write(marks.entries.joinToString("\n") { "${it.key} ${it.value}" })
}
