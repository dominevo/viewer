/**
 * native-sound-log: what came of a person's wish to hear the camera, one `live:sound` line per unmute of the native live
 * picture (planning#1368). It says what this side knows: how the audio session answered and when the hub said that it
 * sends the sound. Whether the phone played it, only the native player knows.
 */
import type { LiveSoundWord } from '../audio/live-sound-session.js'
import { log } from '../lib/logger.js'

export const LIVE_SOUND_SCOPE = 'live:sound'
export const SOUND_DUE_MS = 1_000

export interface NativeSoundLine {
  session(word: LiveSoundWord): void
  hub(isOn: boolean, reason: string | null): void
  close(): void
}

export function openNativeSoundLine(deviceId: number, now: () => number = Date.now): NativeSoundLine {
  const startedAt = now()
  let session: LiveSoundWord | null = null
  let hubMs: number | null = null
  let refusal: string | null = null
  let isOver = false

  const due = setTimeout(() => {
    isOver = true
    const facts = { tags: { deviceId }, session, hubMs }
    const hubWhy = hubMs !== null ? null : refusal === null ? 'hub-silent' : `hub-off:${refusal}`
    const why = session === 'failed' ? 'session-failed' : hubWhy
    if (why !== null) log.warn(LIVE_SOUND_SCOPE, 'sound asked for, and none can be heard', { ...facts, why })
    else log.info(LIVE_SOUND_SCOPE, 'sound asked for, and the hub sends it', facts)
  }, SOUND_DUE_MS)

  return {
    session: (word) => {
      session = word
    },
    hub: (isOn, reason) => {
      if (isOver) return
      hubMs = isOn ? now() - startedAt : null
      refusal = isOn ? null : (reason ?? 'no-reason')
    },
    close: () => {
      isOver = true
      clearTimeout(due)
    },
  }
}
