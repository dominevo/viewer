/**
 * native-sound-log: what came of a person's wish to hear the camera, one `live:sound` line per unmute of the native live
 * picture (planning#1368): when the first sound was heard, or after a second the reason why none was. After a reason the
 * first sound, or another reason, is one more line. The view says when its sound is due on the phone's hardware; that a
 * phone on silent lets it through is the session's word, so both are on the line.
 */
import type { LivePictureHeard } from '../../modules/live-picture/src/index'
import type { LiveSoundWord } from '../audio/live-sound-session.js'
import { log } from '../lib/logger.js'

export const LIVE_SOUND_SCOPE = 'live:sound'
/** The view gives its reason after a second; its word has to come over the bridge. */
export const SOUND_DUE_MS = 1_300

export interface NativeSoundLine {
  session(word: LiveSoundWord): void
  hub(isOn: boolean, reason: string | null): void
  view(heard: LivePictureHeard): void
  close(): void
}

export function openNativeSoundLine(deviceId: number, now: () => number = Date.now): NativeSoundLine {
  const startedAt = now()
  let session: LiveSoundWord | null = null
  let hubMs: number | null = null
  let refusal: string | null = null

  const none = (ofView: string, heard: Omit<LivePictureHeard, 'word'> | null): void => {
    clearTimeout(due)
    const hubWhy = refusal === null ? (hubMs === null ? 'hub-silent' : ofView) : `hub-off:${refusal}`
    // Frames that came, or a renderer that failed, are the view's to explain.
    const isOfView = ofView !== 'no-frames' && ofView !== 'view-silent'
    const why = session === 'failed' ? 'session-failed' : isOfView ? ofView : hubWhy
    log.warn(LIVE_SOUND_SCOPE, 'sound asked for, and none can be heard', { tags: { deviceId }, session, hubMs, why, ...heard })
  }
  const due = setTimeout(() => none('view-silent', null), SOUND_DUE_MS)

  return {
    session: (word) => {
      session = word
    },
    hub: (isOn, reason) => {
      hubMs = isOn ? (hubMs ?? now() - startedAt) : null
      refusal = isOn ? null : (reason ?? 'no-reason')
    },
    view: ({ word, afterMs, frames, late, lateByMs, refused, code }) => {
      const facts = { afterMs, frames, late, lateByMs, ...(refused === undefined ? {} : { refused }), ...(code === undefined ? {} : { code }) }
      if (word !== 'heard' || session === 'failed') return none(word, facts)
      clearTimeout(due)
      log.info(LIVE_SOUND_SCOPE, 'the camera is heard', { tags: { deviceId }, session, hubMs, ...facts })
    },
    close: () => clearTimeout(due),
  }
}
