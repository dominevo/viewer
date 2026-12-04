/**
 * highlight-sound-host — the native half of a highlight trigger's SOUND action
 * (planning#936).
 *
 * The embed page used to synthesise the tone with WebAudio, which iOS keeps
 * locked until a touch reaches the page; on the camera-detail screen a
 * full-bleed gesture layer takes every touch, so on an iPad every tone was
 * dropped. The page now posts `highlightSound` and THIS module plays it: a
 * request goes into {@link useHighlightToneStore}, and `HighlightTonePlayer`
 * (mounted once at the app root) plays the bundled asset through the app's
 * existing audio stack (`react-native-video`, session untouched, mixing with
 * whatever else is playing).
 */
import { create } from 'zustand'
import type { HighlightSoundTone, HighlightSoundVolume } from '../../shared/highlight-actions.js'
import { log } from '../lib/logger.js'

export interface HighlightToneRequest {
  /** New for every request, so the player restarts even for the same tone. */
  readonly seq: number
  readonly tone: HighlightSoundTone
  readonly volume: HighlightSoundVolume
}

interface HighlightToneState {
  readonly request: HighlightToneRequest | null
  readonly play: (tone: HighlightSoundTone, volume: HighlightSoundVolume) => void
  /** Clears the request — or, given `seq`, only that request: a finished old
   *  tone must not wipe a newer one. */
  readonly clear: (seq?: number) => void
}

let seq = 0

export const useHighlightToneStore = create<HighlightToneState>((set) => ({
  request: null,
  play: (tone, volume) => set({ request: { seq: ++seq, tone, volume } }),
  clear: (only) =>
    set((s) => (only === undefined || s.request?.seq === only ? { request: null } : s)),
}))

/** Play the tone a page asked for. Never throws. */
export function playHighlightSoundOnHost(
  deviceId: number,
  tone: HighlightSoundTone,
  volume: HighlightSoundVolume,
): void {
  log.info('live:highlight', 'tone playing on host', { tags: { deviceId }, tone, volume })
  useHighlightToneStore.getState().play(tone, volume)
}
