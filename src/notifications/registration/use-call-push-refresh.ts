/** Android only: runs `refreshDoorbellCalls` at app start and on each return (planning#1756). */
import { useEffect } from 'react'
import { Platform } from 'react-native'

import { useAppForeground } from '../../hooks/use-screen-active.js'
import { log } from '../../lib/logger.js'
import { refreshDoorbellCalls } from './runtime.js'

export function useCallPushRefresh(): void {
  const foreground = useAppForeground()
  useEffect(() => {
    if (Platform.OS !== 'android' || !foreground) return
    void refreshDoorbellCalls().catch((e: unknown) =>
      log.warn('notifications', 'doorbell calls could not be refreshed', { error: e instanceof Error ? e.message : String(e) }),
    )
  }, [foreground])
}
