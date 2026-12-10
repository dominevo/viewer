import { router, useRootNavigationState } from 'expo-router'
import { useEffect } from 'react'
import { log } from '../lib/logger.js'
import { callRoutePath, createRingDedupe, noteAnsweredCall, parseAnsweredRing } from './answered-ring.js'

/**
 * Opens the call screen when a doorbell ring is answered (planning#972,
 * SPIKE). Two doors, one screen: the native event while the app is running,
 * and the stored record for a ring answered before JS was up. Renders nothing.
 *
 * The push kit is imported lazily, like every other native door: a binary
 * without the module (an OTA reaches those) does nothing and never throws.
 */
export function CallRouting(): null {
  const navigationKey = useRootNavigationState()?.key
  useEffect(() => {
    if (!navigationKey) return undefined
    let cancelled = false
    let unsubscribe: (() => void) | undefined
    const isNew = createRingDedupe()
    const open = (raw: unknown, door: string): void => {
      const ring = parseAnsweredRing(raw)
      if (ring === null) {
        log.warn('ring', 'answered ring could not be read; nothing opened', { door })
        return
      }
      if (!isNew(ring)) return
      // SPIKE: `ring.hubId` is not acted on; with several hubs saved the camera is looked up on the active one.
      log.info('ring', 'answered; opening the call screen', { door, deviceId: ring.deviceId, hub: ring.hubId ?? 'none' })
      noteAnsweredCall(ring.callId)
      router.navigate(callRoutePath(ring) as Parameters<typeof router.navigate>[0])
    }
    void (async () => {
      try {
        const kit = await import('dominevo-push-kit')
        if (cancelled || !kit.isRingAvailable) return
        unsubscribe = kit.onRingEvent('onRingAnswered', (body) => open(body, 'event'))
        if (__DEV__) {
          // SPIKE: no ring can reach a phone yet (no call-push sender, no Android transport), so a
          // development build rings from the debugger console: `__simulateRing(<cameraId>)`.
          Object.assign(globalThis, {
            __simulateRing: (deviceId: number, name?: string): Promise<boolean> =>
              kit.simulateRing({
                v: 1,
                op: 'ring',
                cid: `sim-${Date.now()}`,
                dev: deviceId,
                ...(name === undefined ? {} : { nam: name }),
                exp: Date.now() + 30_000,
              }),
          })
        }
        const stored = await kit.consumeAnsweredRing()
        if (!cancelled && stored !== null) open(stored, 'stored')
      } catch (e) {
        log.warn('ring', 'ring routing did not start', { error: e instanceof Error ? e.message : String(e) })
      }
    })()
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [navigationKey])
  return null
}
