/**
 * ShareIntakeBridge — Android's way into the share sheet, and the 24 h sweep.
 *
 * iOS arrives through the `dominevo://share?inbox=<id>` link the share extension opens. Android hands the app an
 * intent: the native module copies its content URIs into an inbox and answers the id, here at start (a cold launch
 * from the share sheet) and as an event (the app was already running). The sweep deletes inboxes older than 24 h.
 */
import { useEffect } from 'react'
import { Platform } from 'react-native'
import { useRouter } from 'expo-router'

import { purgeExpiredInboxes } from './share-inbox.js'
import { consumeShareIntent, onShareInbox } from './share-native.js'

export function ShareIntakeBridge(): null {
  const router = useRouter()
  useEffect(() => {
    if (Platform.OS === 'web') return undefined
    void purgeExpiredInboxes()
    if (Platform.OS !== 'android') return undefined
    let cancelled = false
    const open = (inboxId: string): void => router.push({ pathname: '/share', params: { inbox: inboxId } })
    void consumeShareIntent().then((inboxId) => {
      if (!cancelled && inboxId !== null) open(inboxId)
    })
    const stop = onShareInbox(open)
    return () => {
      cancelled = true
      stop()
    }
  }, [router])
  return null
}
