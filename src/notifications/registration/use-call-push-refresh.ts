/**
 * Runs `refreshDoorbellCalls` at app start, on each return and when the network comes back (planning#1756), never on a
 * timer. Mounted at the root: what is owed is paid while signed out too.
 */
import NetInfo from '@react-native-community/netinfo'
import { useEffect } from 'react'
import { Platform } from 'react-native'

import { useAppForeground } from '../../hooks/use-screen-active.js'
import { log } from '../../lib/logger.js'
import { refreshDoorbellCalls } from './runtime.js'

function refresh(): void {
  void refreshDoorbellCalls().catch((e: unknown) =>
    log.warn('notifications', 'doorbell calls could not be refreshed', { error: e instanceof Error ? e.message : String(e) }),
  )
}

export function useCallPushRefresh(): void {
  const foreground = useAppForeground()
  useEffect(() => {
    if (Platform.OS !== 'web' && foreground) refresh()
  }, [foreground])
  useEffect(() => {
    if (Platform.OS === 'web') return
    let wasOffline = false
    return NetInfo.addEventListener(({ isConnected }) => {
      if (isConnected === true && wasOffline) refresh()
      wasOffline = isConnected === false
    })
  }, [])
}
