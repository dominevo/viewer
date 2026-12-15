package expo.modules.dominevopushkit

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

/**
 * The Android half of the share target (planning#1264). `ACTION_SEND` / `ACTION_SEND_MULTIPLE` land on the main
 * activity; this module copies the content URIs it carries into `<cache>/shared-inbox/<uuid>/` with a manifest
 * (the same shape the iOS extension writes) and answers the inbox id. The intent is consumed once.
 */
class ShareInboxModule : Module() {
  private var retryPending = false

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("ShareInbox")

    Events("onShareInbox")

    // A cold start from the share sheet: the launching intent. When the activity is not attached yet the share is
    // not lost: one retry runs on the first new intent or foreground (see below).
    AsyncFunction("consumeShareIntent") {
      val intent = appContext.currentActivity?.intent
      if (intent == null) {
        Log.w(TAG, "consumeShareIntent: no activity or intent yet; retrying on the first new intent or foreground")
        retryPending = true
      }
      intent?.let { consume(it) }
    }

    // The app was already running: the share arrives as a new intent.
    OnNewIntent { intent ->
      retryPending = false
      consume(intent)?.let { sendEvent("onShareInbox", mapOf("inboxId" to it)) }
    }

    // The one retry of a cold start that found no activity.
    OnActivityEntersForeground {
      if (!retryPending) return@OnActivityEntersForeground
      retryPending = false
      appContext.currentActivity?.intent?.let { consume(it) }?.let { sendEvent("onShareInbox", mapOf("inboxId" to it)) }
    }
  }

  private fun consume(intent: Intent): String? {
    val uris = ShareIntentUris.of(intent) ?: return null
    // Spent: a second read, or a configuration change, must not copy the files again.
    intent.action = null
    intent.removeExtra(Intent.EXTRA_STREAM)
    return copyToInbox(uris)
  }

  private fun copyToInbox(uris: List<Uri>): String? {
    val id = UUID.randomUUID().toString()
    val dir = File(File(context.cacheDir, "shared-inbox"), id).apply { mkdirs() }
    val files = JSONArray()
    uris.forEachIndexed { index, uri ->
      val name = displayName(uri)
      val stored = ShareIntentUris.storedName(index, name)
      val target = File(dir, stored)
      val copied = runCatching {
        context.contentResolver.openInputStream(uri)?.use { input -> target.outputStream().use { input.copyTo(it) } } != null
      }.getOrDefault(false)
      if (!copied) {
        target.delete()
        return@forEachIndexed
      }
      files.put(
        JSONObject()
          .put("file", stored)
          .put("name", name)
          .put("size", target.length())
          .put("mimeType", mimeOf(uri, name)),
      )
    }
    if (files.length() == 0) {
      dir.deleteRecursively()
      return null
    }
    File(dir, "manifest.json").writeText(JSONObject().put("files", files).toString())
    return id
  }

  private fun displayName(uri: Uri): String {
    val fromProvider = runCatching {
      context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) cursor.getString(0) else null
      }
    }.getOrNull()
    return fromProvider?.takeIf { it.isNotBlank() } ?: uri.lastPathSegment ?: "file"
  }

  private fun mimeOf(uri: Uri, name: String): String? =
    context.contentResolver.getType(uri)
      ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())

  private companion object {
    const val TAG = "ShareInbox"
  }
}
