/**
 * The hub client the Row level reads and writes through: the connection's, or a fixture's (the dev route that draws
 * the Row for screenshots reaches no hub). Also the query-key roots and the id chunking the hub's limits ask for.
 */
import { createContext, useContext } from 'react'

import { useOptionalConnection } from '../connection/ConnectionProvider.js'
import { useLiveSystem } from '../connection/use-live-system.js'
import { isCapClient } from '../data/cap-query.js'

/** Under `accessories`: a `device.state-changed` event re-reads the tiles, like every other live row of the panel. */
export const LEVEL_TILES_ROOT = ['v2', 'accessories', 'device-levels'] as const
/** The designs are state-free; they move with the device's structure, never with its state. */
export const LEVEL_DESIGNS_ROOT = ['v2', 'device-levels', 'designs'] as const

/** `getDeviceDesigns` answers at most this many devices a call. */
export const DESIGNS_BATCH_MAX = 32
/** `getTiles` answers at most this many. */
export const TILES_BATCH_MAX = 64
/** `readValues` answers at most this many items. */
export const VALUES_BATCH_MAX = 32

export const LevelsFixtureHub = createContext<Record<string, unknown> | null>(null)

export interface LevelClient {
  readonly client: Record<string, unknown> | null
  readonly connected: boolean
  /** The first connection, or a new one after a loss, is on its way: an answer may still come. */
  readonly connecting: boolean
}

export function useLevelClient(): LevelClient {
  const fixture = useContext(LevelsFixtureHub)
  const connection = useOptionalConnection()
  const system = useLiveSystem(connection?.controller)
  if (fixture !== null) return { client: fixture, connected: true, connecting: false }
  if (connection === null) throw new Error('useConnection must be used within ConnectionProvider')
  return {
    client: system !== null && isCapClient(system.trpcClient) ? system.trpcClient : null,
    connected: connection.state === 'connected',
    connecting: connection.state === 'connecting',
  }
}

/** `items` in slices of at most `size`, in order. */
export function chunked<T>(items: readonly T[], size: number): readonly (readonly T[])[] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}
