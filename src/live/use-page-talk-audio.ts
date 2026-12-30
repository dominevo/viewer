/**
 * use-page-talk-audio: the phone's sound session while the page has the microphone (planning#1368): the camera's sound
 * goes on, on the speaker, and nothing else of the app takes the session meanwhile. The same as for the app's own talk
 * session (`use-intercom.ts`).
 */
import { useMemo } from 'react'
import { configureForIntercom, configureForPlayback } from '../audio/audio-session.js'
import { useAudioClaim } from '../audio/use-audio-claim.js'
import { log } from '../lib/logger.js'
import type { PageTalkAudio } from './use-page-intercom.js'

const wordOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

export function usePageTalkAudio(deviceId: number): PageTalkAudio {
  // Taken in the press and dropped when the talk is over: no effect decides it.
  const claim = useAudioClaim('intercom', false)
  return useMemo(() => {
    const failed = (what: string) => (e: unknown): void =>
      log.warn('intercom', 'the sound session of the page’s talk', { tags: { deviceId }, what, error: wordOf(e) })
    return {
      prepare: async () => {
        claim.take()
        await configureForIntercom().catch(failed('begin'))
      },
      done: () => {
        // At once: the next press may come before the session is back.
        claim.drop()
        void configureForPlayback().catch(failed('end'))
      },
    }
  }, [claim, deviceId])
}
