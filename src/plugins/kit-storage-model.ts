/**
 * kit-storage-model — the key scheme and the store behind `useKitStorage(namespace)` (host API 9,
 * planning#1247). Pure over a `KvStore`: a plugin's entries live under the hub AND the signed-in
 * user that wrote them, so two hubs or two people on one device never read each other's entries.
 */
import type { KvStore } from '../connection/server-store.js'

/** The family every plugin entry lives in; declared in `store/storage-levels.ts`. */
export const KIT_STORAGE_KEY_PREFIX = 'dominevo.v2.kit-storage.'

/** Who the entries belong to. */
export interface KitStorageScope {
  readonly serverId: string
  readonly userId: string
}

/** What a plugin gets: strings in, strings out, one namespace. */
export interface KitStorage {
  /** `false` while the hub or the signed-in user is not known yet; every call rejects until then. */
  readonly ready: boolean
  getItem: (key: string) => Promise<string | null>
  setItem: (key: string, value: string) => Promise<void>
  removeItem: (key: string) => Promise<void>
}

/**
 * `<prefix><server>:<user>:<namespace>:<key>`, each part percent-encoded so a `:` inside one can
 * never be read as a separator (`a:b` + `c` and `a` + `b:c` are different entries).
 */
export function kitStorageKey(scope: KitStorageScope, namespace: string, key: string): string {
  return [scope.serverId, scope.userId, namespace, key].map(encodeURIComponent).join(':').replace(/^/, KIT_STORAGE_KEY_PREFIX)
}

export function createKitStorage(kv: KvStore, scope: KitStorageScope | null, namespace: string): KitStorage {
  const keyOf = (key: string): string => {
    if (scope === null) throw new Error('kit storage is not ready: the hub or the signed-in user is not known yet')
    if (namespace === '' || key === '') throw new Error('kit storage needs a namespace and a key')
    return kitStorageKey(scope, namespace, key)
  }
  return {
    ready: scope !== null,
    getItem: async (key) => kv.getItem(keyOf(key)),
    setItem: async (key, value) => kv.setItem(keyOf(key), value),
    removeItem: async (key) => kv.removeItem(keyOf(key)),
  }
}
