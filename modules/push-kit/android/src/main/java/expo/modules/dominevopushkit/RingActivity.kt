package expo.modules.dominevopushkit

import android.app.Activity
import android.graphics.Typeface
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Two jobs, one activity. `ACTION_RING`: the ring screen the full-screen intent
 * shows over the lock screen (a prototype: a name and two buttons; the real
 * layout is designed with the operator). `ACTION_ANSWER`: where the
 * notification's Answer action lands, with no UI of its own.
 */
class RingActivity : Activity() {
  private val handler = Handler(Looper.getMainLooper())

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val call = RingCall.fromIntent(intent)
    if (call == null) {
      finish()
      return
    }
    if (intent.action == ACTION_ANSWER) {
      RingNotifier.answer(this, call)
      return
    }
    setContentView(ringView(call))
    // The notification times out on its own; the screen must not outlive it.
    handler.postDelayed({ finish() }, call.ringMillis())
  }

  override fun onDestroy() {
    handler.removeCallbacksAndMessages(null)
    super.onDestroy()
  }

  private fun ringView(call: RingCall): LinearLayout {
    val pad = (24 * resources.displayMetrics.density).toInt()
    val title = TextView(this).apply {
      text = call.displayName ?: getString(R.string.ring_caller_fallback)
      textSize = 28f
      setTypeface(typeface, Typeface.BOLD)
      gravity = Gravity.CENTER
    }
    val subtitle = TextView(this).apply {
      text = getString(R.string.ring_incoming_text)
      textSize = 16f
      gravity = Gravity.CENTER
      setPadding(0, pad / 2, 0, pad * 2)
    }
    val answer = Button(this).apply {
      text = getString(R.string.ring_answer)
      setOnClickListener { RingNotifier.answer(this@RingActivity, call) }
    }
    val decline = Button(this).apply {
      text = getString(R.string.ring_decline)
      setOnClickListener {
        RingNotifier.decline(this@RingActivity, call)
        finish()
      }
    }
    val buttons = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER
      addView(decline, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
      addView(answer, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
    }
    return LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setPadding(pad, pad, pad, pad)
      addView(title, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
      addView(subtitle, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
      addView(buttons, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
    }
  }

  companion object {
    const val ACTION_RING = "expo.modules.dominevopushkit.RING"
    const val ACTION_ANSWER = "expo.modules.dominevopushkit.ANSWER"
  }
}
