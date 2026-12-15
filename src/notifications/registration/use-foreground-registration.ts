/**
 * Runs the push registration pass once per app foreground, at the app root.
 *
 * Without it the pass ran only from the Settings row and the Notifications plugin app, so a native upgrade never
 * told the hub the new app version (the coordinator re-registers when the stored version differs). A pass with
 * nothing owed makes no hub call. Native only; needs a live connection to the bound hub; at most once per
 * foreground, and not again within `FOREGROUND_REGISTRATION_MIN_GAP_MS` unless the hub changed.
 */
import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import { useConnection } from '../../connection/ConnectionProvider.js'
import { useAppForeground } from '../../hooks/use-screen-active.js'
import { useActiveServerId } from '../../store/server-scope.js'
import { syncPushRegistration } from './runtime.js'

export const FOREGROUND_REGISTRATION_MIN_GAP_MS = 10 * 60 * 1000

interface LastPass {
  readonly hubKey: string
  readonly at: number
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
    const now = Date.now()
    const prev = last.current
    if (prev !== null && prev.hubKey === hubKey && now - prev.at < FOREGROUND_REGISTRATION_MIN_GAP_MS) return
    last.current = { hubKey, at: now }
    void syncPushRegistration()
  }, [foreground, connected, hubKey])
}
