/**
 * highlight-sound — the short tone a highlight trigger plays (planning#861).
 *
 * Synthesised with WebAudio, so the OTA needs no native audio module and no
 * asset. The notes per tone and the gain per volume are plain data
 * ({@link TONE_NOTES}, {@link VOLUME_GAIN}); only {@link playHighlightTone}
 * touches the platform.
 *
 * ## Autoplay
 *
 * A browser — and the iOS WebView above all — starts an `AudioContext`
 * `suspended` until the page has had a user gesture. The embed is a live player
 * the operator taps, so one gesture normally arrives soon after load:
 * {@link armHighlightSoundUnlock} listens for the first one and resumes the
 * context. A tone requested before that is dropped, not queued (a late alarm is
 * worse than none), and the reason is logged ONCE rather than on every trigger.
 *
 * ## Other apps' sound
 *
 * The context runs from the first touch and must not take the phone's sound
 * (planning#1771). A context's default type is `ambient`, which mixes
 * (https://w3c.github.io/audio-session/ §6.1), and in our app's web view
 * `page-sound` states `ambient` for the page while nothing else is heard.
 */
import type { HighlightSoundTone, HighlightSoundVolume } from '../../../shared/highlight-actions'

export interface ToneNote {
  /** Frequency in Hz. */
  readonly hz: number
  /** Start offset from the tone's start, seconds. */
  readonly at: number
  /** Duration, seconds. */
  readonly length: number
}

export const TONE_NOTES: Readonly<Record<HighlightSoundTone, readonly ToneNote[]>> = {
  beep: [{ hz: 880, at: 0, length: 0.18 }],
  chime: [
    { hz: 660, at: 0, length: 0.16 },
    { hz: 990, at: 0.18, length: 0.24 },
  ],
  alert: [
    { hz: 740, at: 0, length: 0.14 },
    { hz: 740, at: 0.2, length: 0.14 },
    { hz: 740, at: 0.4, length: 0.14 },
  ],
}

export const VOLUME_GAIN: Readonly<Record<HighlightSoundVolume, number>> = {
  low: 0.08,
  mid: 0.2,
  high: 0.45,
}

/** The slice of an `AudioContext` the unlock and the player use. */
export interface ToneContext {
  readonly state: string
  readonly currentTime: number
  readonly destination: AudioNode
  resume(): Promise<void>
  createOscillator(): OscillatorNode
  createGain(): GainNode
}

let context: ToneContext | null = null
let unlockArmed = false
/** The notes still sounding, or due. */
const sounding = new Set<OscillatorNode>()

function ensureContext(): ToneContext | null {
  if (context) return context
  if (typeof AudioContext === 'undefined') return null
  try {
    context = new AudioContext()
  } catch {
    context = null
  }
  return context
}

/** Test seam: replace (or clear) the shared context and the arm latch. */
export function resetHighlightSoundForTest(ctx: ToneContext | null): void {
  context = ctx
  unlockArmed = false
}

/** Resume the audio context on the first user gesture. Idempotent. */
export const UNLOCK_EVENTS = ['pointerdown', 'touchstart', 'touchend', 'click', 'keydown'] as const

/** iOS only honours `resume()` from `touchend` / `click`, not from `touchstart`,
 *  so every gesture retries and the listeners go only once the context RUNS. */
export function armHighlightSoundUnlock(target: Window = window): void {
  if (unlockArmed || typeof target === 'undefined') return
  unlockArmed = true
  const unlock = (): void => {
    const ctx = ensureContext()
    if (ctx === null) return
    if (ctx.state === 'running') {
      for (const e of UNLOCK_EVENTS) target.removeEventListener(e, unlock)
      return
    }
    void ctx
      .resume()
      .then(() => {
        if (ctx.state === 'running') for (const e of UNLOCK_EVENTS) target.removeEventListener(e, unlock)
      })
      .catch(() => {})
  }
  for (const e of UNLOCK_EVENTS) target.addEventListener(e, unlock)
}

export type ToneResult = 'played' | 'locked' | 'unsupported'

/** Play the tone. Fire-and-forget: never throws; says what happened. */
export function playHighlightTone(tone: HighlightSoundTone, volume: HighlightSoundVolume): ToneResult {
  const ctx = ensureContext()
  if (!ctx) return 'unsupported'
  if (ctx.state !== 'running') {
    void ctx.resume().catch(() => {})
    return 'locked'
  }
  const start = ctx.currentTime
  const peak = VOLUME_GAIN[volume]
  for (const note of TONE_NOTES[tone]) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = note.hz
    const t0 = start + note.at
    gain.gain.setValueAtTime(0.0001, t0)
    gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + note.length)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + note.length + 0.02)
    sounding.add(osc)
    osc.onended = () => sounding.delete(osc)
  }
  return 'played'
}

/** Cut the tone short: its camera is no longer on the page. */
export function stopHighlightTones(): void {
  for (const osc of sounding) osc.stop()
  sounding.clear()
}
