// i18n-ok-file: diagnostic messages for the log, never shown
/**
 * Whose data this page holds in memory, per hub (planning#1558).
 *
 * The stores read the last person's copies when the page loads, also when his
 * session has ended or is on another hub, and keep them after he leaves. On the
 * web the storage cannot say later whose they are: another tab may have replaced
 * everything in it with the next person's. So the owner of every saved hub is
 * written down at boot, from the same storage the stores read, and then follows
 * the live session.
 *
 * User ids, by hub: one person has a different id on each.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { noteStoredSyncBase } from '../account/sync-base-seen.js'
import { userIdOf } from '../auth/session-token.js'
import type { ServerStore } from '../connection/server-store.js'
import { log } from '../lib/logger.js'
import { readPersonLeft } from './person-handover.js'

/** Does the token name a user this page's data is not known to be? Data nobody
 *  is known to own is somebody else's; so is having none, when he has some. */
export type HoldsAnothers = (serverId: string, token: string) => boolean

export interface MemoryOwner {
  /** Boot: write down whose copies the stores read, for every saved hub. */
  readonly recordSaved: (store: ServerStore) => Promise<void>
  readonly holdsAnothers: HoldsAnothers
  /** The same, only when the owner is known: both sides name a user. */
  readonly holdsKnownOther: HoldsAnothers
}

type Owner = readonly [serverId: string, userId: string]

/** The person who left, else the one of the stored session, expired or not.
 *  Beside it, the sync base his copies go with. */
async function savedOwner(store: ServerStore, serverId: string): Promise<readonly Owner[]> {
  try {
    await noteStoredSyncBase(serverId)
    const left = await readPersonLeft(serverId)
    const token = left === null ? await store.getToken(serverId) : null
    const userId = left !== null ? left.userId : token === null ? null : userIdOf(token)
    return userId === null ? [] : [[serverId, userId]]
  } catch (err) {
    log.warn('server-store', 'Could not read whose data is stored', {
      message: err instanceof Error ? err.message : String(err),
    })
    return []
  }
}

export function useMemoryOwner(serverId: string | null, token: string | null): MemoryOwner {
  /** User id by hub; a hub that is not here has no known owner. Kept when the session ends. */
  const owners = useRef<ReadonlyMap<string, string>>(new Map())
  useEffect(() => {
    if (serverId === null || token === null) return
    const userId = userIdOf(token)
    const others = [...owners.current].filter(([id]) => id !== serverId)
    owners.current = new Map(userId === null ? others : [...others, [serverId, userId]])
  }, [serverId, token])

  const recordSaved = useCallback(async (store: ServerStore): Promise<void> => {
    const saved = await Promise.all((await store.getServers()).map((server) => savedOwner(store, server.id)))
    // A session that went live meanwhile knows better than what was stored.
    owners.current = new Map([...saved.flat(), ...owners.current])
  }, [])

  const holdsAnothers = useCallback<HoldsAnothers>((id, next) => {
    const user = userIdOf(next)
    return user !== null && owners.current.get(id) !== user
  }, [])

  const holdsKnownOther = useCallback<HoldsAnothers>(
    (id, next) => owners.current.has(id) && holdsAnothers(id, next),
    [holdsAnothers],
  )

  return useMemo(
    () => ({ recordSaved, holdsAnothers, holdsKnownOther }),
    [recordSaved, holdsAnothers, holdsKnownOther],
  )
}
