/**
 * The mute button of the system call UI, for a call whose talk is the screen's or its page's. The rest of the system's
 * side is the place's (`call/use-system-call.ts`).
 */
import { useEffect, useRef } from 'react'

import { isAnsweredCall } from '../call/answered-ring.js'
import { log } from '../lib/logger.js'
import { ringMuteToAssert, systemMuteNeedsToggle } from '../live/talk-toggle.js'
import type { IntercomController } from '../live/use-intercom.js'

export function useSystemMute(deviceId: number, callId: string | undefined, talk: IntercomController): void {
  const { talking, busy, error, toggle } = talk
  // The live state of the talk, readable from a callback that must not re-subscribe.
  const talkingRef = useRef(talking)
  const toggleRef = useRef(toggle)
  useEffect(() => {
    talkingRef.current = talking
    toggleRef.current = toggle
  }, [talking, toggle])

  useEffect(() => {
    let gone = false
    let unsubscribe = (): void => undefined
    void import('dominevo-push-kit')
      .then((kit) => {
        if (gone || !kit.isRingAvailable) return
        unsubscribe = kit.onRingEvent('onRingMuted', (body) => {
          if (callId === undefined || body['callId'] !== callId || typeof body['muted'] !== 'boolean') return
          if (systemMuteNeedsToggle({ micLive: talkingRef.current, systemMuted: body['muted'] })) toggleRef.current()
        })
      })
      .catch((e: unknown) => log.warn('ring', 'call screen could not reach the ring module', { tags: { deviceId }, error: e instanceof Error ? e.message : String(e) }))
    return () => {
      gone = true
      unsubscribe()
    }
  }, [callId, deviceId])

  // The microphone is off at the answer: listen only, talk on demand with the mic button (or the system mute).
  // The system call UI is told the app's mute state, so its button always shows the truth; an echo is ignored above.
  // It re-asserts when a start settles (busy true to false): a system report swallowed while starting, or a start
  // that failed, would otherwise leave the system UI unmuted over a dead microphone.
  const muteToAssert = ringMuteToAssert({ talking, busy })
  useEffect(() => {
    if (callId === undefined || !isAnsweredCall(callId) || muteToAssert === null) return
    void import('dominevo-push-kit')
      .then((kit) => kit.setRingMuted(callId, muteToAssert))
      .catch((e: unknown) => log.warn('ring', 'mute sync failed', { tags: { deviceId }, error: e instanceof Error ? e.message : String(e) }))
  }, [callId, deviceId, muteToAssert, error])
}
