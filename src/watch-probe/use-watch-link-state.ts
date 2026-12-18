import { useEffect, useState } from 'react'
import { Platform } from 'react-native'
import type { WatchProbeState } from 'dominevo-push-kit'
import { applyWatchState } from './watch-probe-model.js'

/**
 * What the phone can read of the watch link, live while the caller is mounted: the answer of the activation, then every
 * `watch-state` event (a watch that is paired, installed, or opened). Null before the first answer and off iOS.
 * Subscribes BEFORE activating (activation completes asynchronously); events seen before the answer are replayed on it.
 */
export function useWatchLinkState(): WatchProbeState | null {
  const [state, setState] = useState<WatchProbeState | null>(null)
  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined
    let cancelled = false
    let unsubscribe: (() => void) | undefined
    void import('dominevo-push-kit').then(async (kit) => {
      if (cancelled || !kit.isWatchProbeAvailable) return
      const early: unknown[] = []
      let activated = false
      unsubscribe = kit.subscribeWatchProbeResults((body) => {
        if (!activated) early.push(body)
        setState((previous) => applyWatchState(previous, body))
      })
      const initial = await kit.activateWatchProbe()
      activated = true
      if (cancelled) return
      setState(early.reduce<WatchProbeState | null>((current, body) => applyWatchState(current, body), initial))
    })
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [])
  return state
}
