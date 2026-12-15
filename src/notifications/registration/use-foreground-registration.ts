/**
 * Runs the push registration pass once per app foreground, at the app root.
 *
 * Without it the pass ran only from the Settings row and the Notifications plugin app, so a native upgrade never
 * told the hub the new app version (the coordinator re-registers when the stored version differs). Native only;
 * needs a live connection AND the hub client bound to the push runtime (`getBoundHubServerId`), so a pass never
 * runs against "no hub" and never stamps the debounce. At most once per foreground, and not again within
 * `FOREGROUND_REGISTRATION_MIN_GAP_MS` unless the hub changed; a failed pass may retry after
 * `FOREGROUND_REGISTRATION_RETRY_GAP_MS`.
 *
 * Cost of a pass: with notifications off and nothing owed it makes no hub call. With notifications on, the
 * coordinator resolves its provider first, which is one `getPushRelayInfo` call to the hub per pass; kept as is,
 * since skipping it would restructure `registerAndKeep`.
 */
import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import { useConnection } from '../../connection/ConnectionProvider.js'
import { useAppForeground } from '../../hooks/use-screen-active.js'
import { useActiveServerId } from '../../store/server-scope.js'
import { getBoundHubServerId, syncPushRegistration } from './runtime.js'

export const FOREGROUND_REGISTRATION_MIN_GAP_MS = 10 * 60 * 1000
export const FOREGROUND_REGISTRATION_RETRY_GAP_MS = 60 * 1000

interface LastPass {
  readonly hubKey: string
  readonly at: number
  readonly gap: number
}

export function useForegroundRegistration(): void {
  const { state } = useConnection()
  const foreground = useAppForeground()
  const hubKey = useActiveServerId()
  const last = useRef<LastPass | null>(null)
  const connected = state === 'connected'
  useEffect(() => {
    if (Platform.OS !== 'ios' && Platform.OS !== 'android') return
    if (!foreground || !connected || hubKey === null) return
    // The bind effects of the bridge run before this one in the same commit; a mismatch means no hub is bound yet.
    if (getBoundHubServerId() !== hubKey) return
    const now = Date.now()
    const prev = last.current
    if (prev !== null && prev.hubKey === hubKey && now - prev.at < prev.gap) return
    const stamp: LastPass = { hubKey, at: now, gap: FOREGROUND_REGISTRATION_MIN_GAP_MS }
    last.current = stamp
    void syncPushRegistration().then(
      (result) => {
        if (result.kind === 'failed' && last.current === stamp) last.current = { ...stamp, gap: FOREGROUND_REGISTRATION_RETRY_GAP_MS }
      },
      () => {
        if (last.current === stamp) last.current = { ...stamp, gap: FOREGROUND_REGISTRATION_RETRY_GAP_MS }
      },
    )
  }, [foreground, connected, hubKey])
}
