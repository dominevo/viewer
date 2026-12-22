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

// ── Hub-level storage (host API 24, planning#1475) ────────────────────────────────────────────

/** The family a hub-level plugin entry lives in; declared in `store/storage-levels.ts`. */
export const KIT_HUB_STORAGE_KEY_PREFIX = 'dominevo.v2.kit-hub-storage.'

/**
 * `<prefix><server>:<namespace>:<key>`: one copy per hub for everyone who opens the app on this device, the way
 * the Calendar's remembered choices were kept before it became an app (`<base>@<server>`).
 */
export function kitHubStorageKey(serverId: string, namespace: string, key: string): string {
  return [serverId, namespace, key].map(encodeURIComponent).join(':').replace(/^/, KIT_HUB_STORAGE_KEY_PREFIX)
}

/**
 * Entries a built-in screen kept under its own key before it moved into an app. A first read that finds nothing under the
 * kit key falls back to the legacy one, so what a person chose is not lost by the move; every write goes to the kit key.
 */
export interface KitHubStorageLegacy {
  readonly namespace: string
  readonly key: string
  /** The legacy storage key of one hub's copy. */
  readonly legacyKeyOf: (serverId: string) => string
}

export function createKitHubStorage(kv: KvStore, serverId: string | null, namespace: string, legacy: readonly KitHubStorageLegacy[] = []): KitStorage {
  const keyOf = (key: string): string => {
    if (serverId === null) throw new Error('kit hub storage is not ready: the hub is not known yet')
    if (namespace === '' || key === '') throw new Error('kit hub storage needs a namespace and a key')
    return kitHubStorageKey(serverId, namespace, key)
  }
  return {
    ready: serverId !== null,
    getItem: async (key) => {
      const own = await kv.getItem(keyOf(key))
      if (own !== null || serverId === null) return own
      const old = legacy.find((entry) => entry.namespace === namespace && entry.key === key)
      return old === undefined ? null : kv.getItem(old.legacyKeyOf(serverId))
    },
    setItem: async (key, value) => kv.setItem(keyOf(key), value),
    removeItem: async (key) => kv.removeItem(keyOf(key)),
  }
}
