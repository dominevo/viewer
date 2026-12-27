/**
 * Root touch probe for #1214: a capture-phase responder on the app root that
 * only observes (returns false, never claims). If a touch reaches here after a
 * PiP return but nothing below responds, the dead layer is inside the app; if
 * it never reaches here, a native window above the app took it.
 */
import { useCallback, useEffect } from 'react'
import { AppState } from 'react-native'
import { noteTouch } from '../apps/launch-acts.js'
import { log } from '../lib/logger.js'
import { noteActive, sampleRootTouch } from '../live/pip-return-clock.js'

export function useRootTouchProbe(): () => boolean {
  useEffect(() => {
    if (AppState.currentState === 'active') noteActive(Date.now())
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') noteActive(Date.now())
    })
    return () => sub.remove()
  }, [])
  return useCallback((): boolean => {
    noteTouch()
    const sample = sampleRootTouch(Date.now())
    if (sample !== null) log.info('live:pip', 'touch-reached-root', { sinceActiveMs: sample.sinceActiveMs })
    return false
  }, [])
}
