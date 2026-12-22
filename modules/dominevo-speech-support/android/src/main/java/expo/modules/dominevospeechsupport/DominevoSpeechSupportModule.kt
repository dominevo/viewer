package expo.modules.dominevospeechsupport

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.util.Log
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Read-only text-to-speech language probe (planning#1466). It starts the system engine only to ask, never speaks, asks
 * for no permission and leaves no engine behind: the engine initialises asynchronously and is always shut down.
 */
class DominevoSpeechSupportModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DominevoSpeechSupport")

    AsyncFunction("textToSpeechLanguageStatus") { languageTag: String, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.resolve(ENGINE_NOT_READY)
      } else {
        val main = Handler(Looper.getMainLooper())
        // The engine's callback is delivered on the thread that created it, so create it where a looper exists.
        main.post { probe(context, languageTag, main, promise) }
      }
    }
  }

  private fun probe(context: Context, languageTag: String, main: Handler, promise: Promise) {
    val settled = AtomicBoolean(false)
    var engine: TextToSpeech? = null
    fun settle(status: String) {
      if (!settled.compareAndSet(false, true)) return
      engine?.shutdown()
      promise.resolve(status)
    }
    val timeout = Runnable { settle(ENGINE_NOT_READY) }
    // Package visibility for the TTS_SERVICE query comes from the expo-speech library manifest.
    engine = TextToSpeech(context) { code ->
      main.removeCallbacks(timeout)
      if (code != TextToSpeech.SUCCESS) {
        settle(ENGINE_NOT_READY)
      } else {
        // This runs on the main looper with the timeout already removed: a throw here would crash the app.
        try {
          settle(statusOf(engine?.isLanguageAvailable(Locale.forLanguageTag(languageTag))))
        } catch (error: Exception) {
          Log.w(LOG_TAG, "isLanguageAvailable failed", error)
          settle(ENGINE_NOT_READY)
        }
      }
    }
    // With no engine installed the callback can run inside the constructor, before `engine` was assigned: settle()
    // could not shut it down then, so do it here and post no timeout for a promise that is already answered.
    if (settled.get()) {
      engine?.shutdown()
      return
    }
    main.postDelayed(timeout, INIT_TIMEOUT_MS)
  }

  /** `isLanguageAvailable`: 0, 1 and 2 are the language with a decreasing match; -1 is a known language whose data is missing. */
  private fun statusOf(code: Int?): String =
    when (code) {
      TextToSpeech.LANG_AVAILABLE, TextToSpeech.LANG_COUNTRY_AVAILABLE, TextToSpeech.LANG_COUNTRY_VAR_AVAILABLE -> AVAILABLE
      TextToSpeech.LANG_MISSING_DATA -> MISSING_DATA
      TextToSpeech.LANG_NOT_SUPPORTED -> NOT_SUPPORTED
      else -> ENGINE_NOT_READY
    }

  private companion object {
    const val LOG_TAG = "DominevoSpeechSupport"
    const val AVAILABLE = "available"
    const val MISSING_DATA = "missing-data"
    const val NOT_SUPPORTED = "not-supported"
    const val ENGINE_NOT_READY = "engine-not-ready"
    const val INIT_TIMEOUT_MS = 5000L
  }
}
