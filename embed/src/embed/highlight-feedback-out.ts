/**
 * highlight-feedback-out — what the page does when a highlight trigger rises
 * (planning#861, planning#936): vibration and sound, and the log trail that says
 * which of them actually happened.
 *
 * Inside the native app both go to the HOST (`highlightVibrate`,
 * `highlightSound`): the WebView cannot vibrate, and its WebAudio context can
 * never be unlocked while a gesture layer sits above it. On the plain web build
 * there is no host, so the tone is synthesised here and a locked context is
 * logged as a skip with its reason.
 *
 * Every step goes through the shared host log channel, tagged with the camera,
 * so "did not fire" and "fired silently" are told apart in the client log. A
 * noisy trigger must not flood it: one line per (message, camera, reason) per
 * window.
 */
import type { FeedbackPlan } from '../../../shared/highlight-feedback'
import type {
  HighlightSoundTone,
  HighlightSoundVolume,
  HighlightVibrationIntensity,
} from '../../../shared/highlight-actions'
import { emitHost } from './host-bridge'
import { highlightSoundMsg, highlightVibrateMsg, postToHost, type GridHostMessage } from './grid-messages'
import { playHighlightTone, type ToneResult } from './highlight-sound'

export const HIGHLIGHT_LOG_SCOPE = 'highlight'
/** One line per key per this window. */
export const HIGHLIGHT_LOG_WINDOW_MS = 10_000

export type HighlightLogFn = (msg: string, data: Record<string, unknown>) => void

export interface FeedbackOutDeps {
  readonly hasNativeHost: () => boolean
  readonly post: (msg: GridHostMessage) => void
  readonly playLocal: (tone: HighlightSoundTone, volume: HighlightSoundVolume) => ToneResult
  readonly log: HighlightLogFn
}

export interface FeedbackSettings {
  readonly vibrationIntensity?: HighlightVibrationIntensity
  readonly soundTone?: HighlightSoundTone
  readonly soundVolume?: HighlightSoundVolume
}

/** A rate-limited writer: the same message for the same camera and reason is
 *  let through once per `windowMs`. */
export function createHighlightLog(
  write: (msg: string, data: Record<string, unknown>) => void,
  now: () => number,
  windowMs: number,
): HighlightLogFn {
  const last = new Map<string, number>()
  return (msg, data) => {
    const key = `${msg}|${String(data['deviceId'])}|${String(data['reason'] ?? '')}`
    const at = now()
    const prev = last.get(key)
    if (prev !== undefined && at - prev < windowMs) return
    last.set(key, at)
    write(msg, data)
  }
}

function hostPresent(): boolean {
  return (window as unknown as { ReactNativeWebView?: unknown }).ReactNativeWebView !== undefined
}

const defaultDeps: FeedbackOutDeps = {
  hasNativeHost: hostPresent,
  post: postToHost,
  playLocal: playHighlightTone,
  log: createHighlightLog(
    (msg, data) => emitHost({ type: 'log', scope: HIGHLIGHT_LOG_SCOPE, msg, data }),
    () => Date.now(),
    HIGHLIGHT_LOG_WINDOW_MS,
  ),
}

const SKIP_REASON: Readonly<Record<Exclude<ToneResult, 'played'>, string>> = {
  locked: 'audio-locked',
  unsupported: 'no-audio-context',
}

export function emitHighlightFeedback(
  deviceId: number,
  plan: Pick<FeedbackPlan, 'vibrate' | 'sound'>,
  cfg: FeedbackSettings,
  deps: FeedbackOutDeps = defaultDeps,
): void {
  if (!plan.vibrate && !plan.sound) return
  deps.log('trigger rose', { deviceId, vibrate: plan.vibrate, sound: plan.sound })
  if (plan.vibrate) {
    deps.post(highlightVibrateMsg(deviceId, cfg.vibrationIntensity ?? 'medium'))
    deps.log('vibration requested', { deviceId })
  }
  if (!plan.sound) return
  const tone = cfg.soundTone ?? 'beep'
  const volume = cfg.soundVolume ?? 'mid'
  if (deps.hasNativeHost()) {
    deps.post(highlightSoundMsg(deviceId, tone, volume))
    deps.log('sound requested from host', { deviceId, tone, volume })
    return
  }
  const result = deps.playLocal(tone, volume)
  if (result === 'played') deps.log('tone played', { deviceId, tone, volume })
  else deps.log('tone skipped', { deviceId, reason: SKIP_REASON[result] })
}
