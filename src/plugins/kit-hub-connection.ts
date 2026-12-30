/** `useKitHubConnection` (planning#1696): whether the hub is there, and since when, so a page can say since when. */
import { useMemo, useState } from 'react'

import { useConnection } from '../connection/ConnectionProvider.js'

/** `offline` is said once a lost link has stayed lost for a few seconds; until then it is `connecting`. */
export type KitHubConnectionStatus = 'connected' | 'connecting' | 'offline'

export interface KitHubConnection {
  readonly status: KitHubConnectionStatus
  /** Epoch ms. Connected: since when. Otherwise: when the app noticed the hub was gone (which may be later than when it went), or began to dial it. */
  readonly since: number
}

const STATUS = { connected: 'connected', connecting: 'connecting', disconnected: 'offline' } as const

export function useKitHubConnection(): KitHubConnection {
  const connection = useConnection()
  const status = STATUS[connection.state]
  // A connection that does not say (a fixture) is as old as the page.
  const [mountedAt] = useState(() => Date.now())
  const since = connection.since ?? mountedAt
  return useMemo(() => ({ status, since }), [status, since])
}
