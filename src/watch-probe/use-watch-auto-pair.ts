import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useServer } from '../app/ServerProvider.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { useAppForeground } from '../hooks/use-screen-active.js'
import { log } from '../lib/logger.js'
import { createWatchPairer, type WatchPairer } from './watch-pairer.js'
import { notifyWatchPaired } from './watch-paired-signal.js'
import { currentHubBases, pairingEvents, pairWatchOnce } from './watch-pair-runner.js'
import { loadPairingOutcome, savePairingOutcome, useWatchPairingStore } from './watch-pairing-store.js'
import { bringUpWatchLink } from './watch-link-bootstrap.js'
import { rememberWatchWalkie } from '../notifications/registration/walkie-tokens.js'
import { WATCH_PROBE_SCOPE } from './watch-probe-model.js'

/**
 * Pairs the Apple Watch without anyone asking (planning#1242). Mounted once in the authenticated shell, inside the
 * connection: it listens to what the watch reports, and pairs through the one runner (`watch-pair-runner.ts`) when the
 * policy (`watch-auto-pair-policy.ts`) says so. iOS only; where the native kit is absent it never pairs.
 *
 * Order matters like in the favourites bridge: the subscription comes BEFORE the session is activated, so the watch's
 * first report is not missed.
 */
export function useWatchAutoPair(): void {
  const { controller, state } = useConnection()
  const { server } = useServer()
  const foreground = useAppForeground()
  const pairerRef = useRef<WatchPairer | null>(null)
  const hub = server?.id ?? null
  const connected = state === 'connected'

  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined
    let cancelled = false
    let unsubscribe: (() => void) | undefined
    const pairer = createWatchPairer({
      run: (hubKey) => pairWatchOnce(controller, hubKey),
      onPaired: notifyWatchPaired,
      loadOutcome: loadPairingOutcome,
      saveOutcome: savePairingOutcome,
      now: Date.now,
      startTimer: (fn, ms) => {
        const id = setTimeout(fn, ms)
        return () => clearTimeout(id)
      },
      info: (message) => log.info(WATCH_PROBE_SCOPE, message),
      onChange: (row) => useWatchPairingStore.getState().setRow(row),
    })
    pairerRef.current = pairer
    useWatchPairingStore.getState().bind(pairer.pairAgain)
    void import('dominevo-push-kit').then(async (kit) => {
      unsubscribe = (await bringUpWatchLink(kit, {
          pushEvent: pairingEvents.push,
          receive: pairer.receive,
          observe: (body) => {
            void rememberWatchWalkie(kit, AsyncStorage, body).catch((e: unknown) => log.warn(WATCH_PROBE_SCOPE, 'walkie registration not kept', { error: String(e) }))
          },
        }, () => cancelled)) ?? undefined
    })
    return () => {
      cancelled = true
      unsubscribe?.()
      pairer.dispose()
      pairerRef.current = null
      useWatchPairingStore.getState().bind(null)
    }
  }, [controller])

  useEffect(() => {
    pairerRef.current?.setInputs({ hub, connected, getHubBases: () => currentHubBases(controller) })
  }, [controller, hub, connected])

  useEffect(() => {
    if (foreground) pairerRef.current?.foreground()
  }, [foreground])
}
