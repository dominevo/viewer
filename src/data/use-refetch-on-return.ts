/**
 * use-refetch-on-return — read again when the screen comes back in front. The first focus is the mount,
 * which the query reads by itself; a covered screen stays mounted, so nothing else would.
 */
import { useCallback, useRef } from 'react'
import { useFocusEffect } from 'expo-router'

import { useConnection } from '../connection/ConnectionProvider.js'

export function useRefetchOnReturn(refetch: () => unknown, enabled = true): void {
  const connected = useConnection().state === 'connected'
  const seen = useRef(false)
  useFocusEffect(
    useCallback(() => {
      if (seen.current && enabled && connected) void refetch()
      seen.current = true
    }, [refetch, enabled, connected]),
  )
}
