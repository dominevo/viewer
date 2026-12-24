/**
 * use-held-hub-url — the hub address a plain HTTP read (a still, a crop, a media file) uses, HELD
 * across a socket that is closed and reopened (planning#1531).
 *
 * Such a read needs nothing from the WebSocket. Its address used to be built only while the
 * connection read `connected`, and the app closes its own socket on every departure
 * (`background-suspend.ts`): each tile on screen lost its source when the app left and loaded again
 * when it came back. `use-snapshot.ts` documents the same defect for snapshots.
 *
 * The address is still first LEARNT from a connected state, so a cold start asks nothing of a route
 * that has not answered yet: a failed image latches until its address changes. Once learnt it stays
 * until a connected state names another one. A server switch remounts the connected subtree
 * (`app/(app)/_layout.tsx`), so a held address never outlives its hub.
 *
 * No `react-native` import: `src/data` hooks load this in the node-environment suite.
 */
import { useState } from 'react'

import { useConnection } from './ConnectionProvider.js'

export function useHeldHubUrl(): string | null {
  const { controller, state } = useConnection()
  const live = state === 'connected' ? (controller.getSystem()?.serverUrl ?? null) : null
  const [held, setHeld] = useState<string | null>(live)
  // Adjusted while rendering: the first connected render must already carry the address.
  if (live !== null && live !== held) setHeld(live)
  return live ?? held
}
