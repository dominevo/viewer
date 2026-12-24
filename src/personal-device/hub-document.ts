/**
 * A small document per hub, on disk: read once, then kept in memory; every change is written before it resolves.
 *
 * Changes run one at a time, each on the result of the one before. A read that FAILS throws and is tried again next
 * time: taking it for "empty" would overwrite what is on disk. A document that is there but unreadable is empty.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { log } from '../lib/logger.js'
import { scopedStorageKey } from '../store/server-scope.js'

export interface HubDocument<T> {
  readonly read: (serverId: string) => Promise<T>
  /** Resolves with the new document once it is on disk; rejects when it could not be read or written. */
  readonly update: (serverId: string, change: (current: T) => T) => Promise<T>
  /** Makes it `empty`, in memory too, and deletes it from the disk; it need not be readable. Rejects when it is still there. */
  readonly clear: (serverId: string, empty: T) => Promise<void>
}

export function createHubDocument<T>(storageKey: string, parse: (raw: unknown) => T): HubDocument<T> {
  const held = new Map<string, T>()
  /** Hubs whose last write failed: memory is ahead of the disk. */
  const unsaved = new Set<string>()
  let chain: Promise<unknown> = Promise.resolve()

  function inOrder<R>(run: () => Promise<R>): Promise<R> {
    const next = chain.then(run, run)
    chain = next.catch(() => undefined)
    return next
  }

  async function load(serverId: string): Promise<T> {
    const known = held.get(serverId)
    if (known !== undefined) return known
    const raw = await AsyncStorage.getItem(scopedStorageKey(storageKey, serverId))
    const loaded = parse(raw === null ? null : parseJson(raw, storageKey))
    held.set(serverId, loaded)
    return loaded
  }

  return {
    read: (serverId) => inOrder(() => load(serverId)),
    update: (serverId, change) =>
      inOrder(async () => {
        const current = await load(serverId)
        const next = change(current)
        if (next === current && !unsaved.has(serverId)) return current
        // Held even when the write fails: this process can still send it.
        held.set(serverId, next)
        unsaved.add(serverId)
        await AsyncStorage.setItem(scopedStorageKey(storageKey, serverId), JSON.stringify(next))
        unsaved.delete(serverId)
        return next
      }),
    clear: (serverId, empty) =>
      inOrder(async () => {
        held.set(serverId, empty)
        unsaved.add(serverId)
        await AsyncStorage.removeItem(scopedStorageKey(storageKey, serverId))
        unsaved.delete(serverId)
      }),
  }
}

function parseJson(raw: string, storageKey: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    log.warn('personal-device', 'a stored document was unreadable and starts empty', { storageKey })
    return null
  }
}
