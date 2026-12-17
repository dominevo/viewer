import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import { useServer } from '../app/ServerProvider.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { useAppForeground } from '../hooks/use-screen-active.js'
import { log } from '../lib/logger.js'
import { createWatchPairer, type WatchPairer } from './watch-pairer.js'
import { currentHubBases, pairingEvents, pairWatchOnce } from './watch-pair-runner.js'
import { loadPairingOutcome, savePairingOutcome, useWatchPairingStore } from './watch-pairing-store.js'
import { parsePairingEvent } from './watch-pairing.js'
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
      run: () => pairWatchOnce(controller),
      loadOutcome: loadPairingOutcome,
      saveOutcome: savePairingOutcome,
      now: Date.now,
      info: (message) => log.info(WATCH_PROBE_SCOPE, message),
      onChange: (row) => useWatchPairingStore.getState().setRow(row),
    })
    pairerRef.current = pairer
    useWatchPairingStore.getState().bind(pairer.pairAgain)
    void import('dominevo-push-kit').then(async (kit) => {
      if (cancelled || !kit.isWatchProbeAvailable) return
      unsubscribe = kit.subscribeWatchProbeResults((body) => {
        const event = parsePairingEvent(body)
        if (event !== null) pairingEvents.push(event)
        else pairer.receive(body)
      })
      const link = await kit.activateWatchProbe()
      // A native build older than `activated` does not say it; the session was activated then.
      if (!cancelled) pairer.receive({ kind: 'watch-state', installed: link.installed, activated: link.activated })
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
    pairerRef.current?.setInputs({ hub, connected, hubBases: currentHubBases(controller) })
  }, [controller, hub, connected])

  useEffect(() => {
    if (foreground) pairerRef.current?.foreground()
  }, [foreground])
}
