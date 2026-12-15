package expo.modules.dominevopushkit

import android.content.Intent
import android.net.Uri
import android.os.Build

/** What a share intent carries, and the name a copy gets in the inbox. */
object ShareIntentUris {
  /** The content URIs of an `ACTION_SEND` / `ACTION_SEND_MULTIPLE` intent, or null for any other intent or none. */
  fun of(intent: Intent): List<Uri>? {
    val uris = when (intent.action) {
      Intent.ACTION_SEND -> listOfNotNull(parcelable(intent))
      Intent.ACTION_SEND_MULTIPLE -> parcelables(intent)
      else -> return null
    }
    return uris.takeIf { it.isNotEmpty() }
  }

  /** Position plus the original extension: two files named alike never collide and no sender-chosen name is a path. */
  fun storedName(index: Int, original: String): String {
    val ext = original.substringAfterLast('.', "").filter { it.isLetterOrDigit() }
    return if (ext.isEmpty()) index.toString() else "$index.$ext"
  }

  @Suppress("DEPRECATION")
  private fun parcelable(intent: Intent): Uri? =
    if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
    else intent.getParcelableExtra(Intent.EXTRA_STREAM)

  @Suppress("DEPRECATION")
  private fun parcelables(intent: Intent): List<Uri> =
    (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
    else intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)) ?: emptyList()
}
