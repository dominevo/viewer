/**
 * Whose data this tab holds in memory, per hub (planning#1558).
 *
 * The stores (camera names, grids, preferences) keep the last person's values
 * after his session ends, for him to come back to. The live token cannot say
 * whose they are by then, and on the web neither can the storage: another tab
 * may have replaced everything in it with the next person's.
 */
import { useCallback, useEffect, useRef } from 'react'
import { isOtherTokenUser } from '../auth/session-token.js'

/** Is what this tab holds for the hub PROVEN to be somebody else's than the token's user? */
export type HoldsAnothers = (serverId: string, token: string) => boolean

export function useMemoryOwner(serverId: string | null, token: string | null): HoldsAnothers {
  /** The last token that was live here, by hub. Kept when its session ends. */
  const lastLive = useRef<ReadonlyMap<string, string>>(new Map())
  useEffect(() => {
    if (serverId === null || token === null) return
    lastLive.current = new Map([...lastLive.current, [serverId, token]])
  }, [serverId, token])

  return useCallback((id, next) => isOtherTokenUser(lastLive.current.get(id) ?? null, next), [])
}
