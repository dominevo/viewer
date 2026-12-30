/**
 * use-held-hub-url — the hub address a plain HTTP read (a still, a crop, a media file) uses, HELD
 * across a socket that is closed and reopened (planning#1531).
 *
 * Such a read needs nothing from the WebSocket. Its address used to be built only while the
 * connection read `connected`, and the app closes its own socket on every departure
 * (`background-suspend.ts`): each tile on screen lost its source when the app left and loaded again
 * when it came back. `use-snapshot.ts` documents the same defect for snapshots.
 *
 * The address is first LEARNT from a connected state, so a cold start asks nothing of a route that
 * has not answered yet. Once learnt it stays until a connected state names another one. A server
 * switch remounts the connected subtree (`app/(app)/_layout.tsx`), so a held address never outlives
 * its hub.
 *
 * While the socket is closed the held address is the LAST one that answered, which may no longer be
 * reachable (another network on the way back). A read made then can fail, so every reader keys its
 * failure on the address AND on {@link useHubReturns}: another address, or a return to connected at
 * the same one, starts one new request.
 *
 * The readers send the live access token with the request, so while not connected the token goes to
 * that last address. `use-thumb-auth.ts` does the same for thumbnails (it reads the system's route
 * whatever the state). A LAN route can be plain `http://` on a native build (the hub advertises its
 * LAN listener that way, `endpoint-discovery.ts`), so on a foreign network that request is a
 * cleartext one to whoever holds the address. Not changed here; stated so it is not rediscovered.
 *
 * No `react-native` import: `src/data` hooks load this in the node-environment suite.
 */
import { useState } from 'react'

import { useConnection } from './ConnectionProvider.js'
import { useLiveSystem } from './use-live-system.js'

export function useHeldHubUrl(): string | null {
  const { controller, state } = useConnection()
  const system = useLiveSystem(controller)
  const live = state === 'connected' ? (system?.serverUrl ?? null) : null
  const [held, setHeld] = useState<string | null>(live)
  // Adjusted while rendering: the first connected render must already carry the address.
  if (live !== null && live !== held) setHeld(live)
  return live ?? held
}

interface ReturnCount {
  readonly connected: boolean
  readonly returns: number
}

/**
 * How many times the connection came BACK to connected since this reader mounted. A reader that
 * latched a failure keys the latch on it, so one new request follows each return.
 */
export function useHubReturns(): number {
  const connected = useConnection().state === 'connected'
  const [seen, setSeen] = useState<ReturnCount>({ connected, returns: 0 })
  if (seen.connected === connected) return seen.returns
  const next: ReturnCount = { connected, returns: seen.returns + (connected ? 1 : 0) }
  setSeen(next)
  return next.returns
}
