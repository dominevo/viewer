/**
 * Root touch probe for #1214: a capture-phase responder on the app root that
 * only observes (returns false, never claims). If a touch reaches here after a
 * PiP return but nothing below responds, the dead layer is inside the app; if
 * it never reaches here, a native window above the app took it.
 */
import { useCallback, useEffect, useMemo } from 'react'
import { AppState, Platform } from 'react-native'
import { noteTouch } from '../apps/launch-acts.js'
import { log } from '../lib/logger.js'
import { appStateChanged, noteRawTouch, noteResponderTouch } from '../lib/touch-census.js'
import { noteActive, sampleRootTouch } from '../live/pip-return-clock.js'

export interface RootTouchProbe {
  /** The raw touch, before any responder is asked (planning#1777's census). */
  readonly onTouchStartCapture: () => void
  /** Always false: it observes and never claims. */
  readonly onStartShouldSetResponderCapture: () => boolean
}

export function useRootTouchProbe(): RootTouchProbe {
  useEffect(() => {
    const census = Platform.OS !== 'web'
    if (AppState.currentState === 'active') {
      noteActive(Date.now())
      if (census) appStateChanged('active')
    }
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') noteActive(Date.now())
      if (census) appStateChanged(next)
    })
    return () => sub.remove()
  }, [])
  const onTouchStartCapture = useCallback((): void => {
    if (Platform.OS !== 'web') noteRawTouch()
  }, [])
  const onStartShouldSetResponderCapture = useCallback((): boolean => {
    if (Platform.OS !== 'web') noteResponderTouch()
    noteTouch()
    const sample = sampleRootTouch(Date.now())
    if (sample !== null) log.info('live:pip', 'touch-reached-root', { sinceActiveMs: sample.sinceActiveMs })
    return false
  }, [])
  return useMemo(
    () => ({ onTouchStartCapture, onStartShouldSetResponderCapture }),
    [onTouchStartCapture, onStartShouldSetResponderCapture],
  )
}
