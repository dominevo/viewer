import { useEffect, useRef } from 'react'
import { postLiveTalk } from './host-bridge'
import type { MicState } from './use-exclusive-intercom'

/**
 * Tells the notification content extension while a voice is going out (planning#1298): `talking: true` when this
 * device's microphone session starts, `false` when it ends, switches device or the page goes away mid-talk, so the
 * extension never keeps its recording audio session after the page that asked for it. A host without the handler
 * (web, the app's WebView) takes none of it.
 */
export function useLiveTalkPost(activeMicId: number | null, micState: MicState): void {
  const talkingRef = useRef<number | null>(null)
  useEffect(() => {
    const talking = activeMicId !== null && (micState === 'starting' || micState === 'talking')
    if (talking && talkingRef.current !== activeMicId) {
      if (talkingRef.current !== null) postLiveTalk(talkingRef.current, false)
      talkingRef.current = activeMicId
      postLiveTalk(activeMicId, true)
    } else if (!talking && talkingRef.current !== null) {
      postLiveTalk(talkingRef.current, false)
      talkingRef.current = null
    }
  }, [activeMicId, micState])
  // The page is gone mid-talk (the notification closed): the extension must hear it ended.
  useEffect(
    () => () => {
      if (talkingRef.current !== null) {
        postLiveTalk(talkingRef.current, false)
        talkingRef.current = null
      }
    },
    [],
  )
}
