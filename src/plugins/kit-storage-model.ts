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
 * Entries a built-in screen kept under its own key before it moved into an app. The first read of such an entry ADOPTS
 * the legacy value: it is copied into the kit key and a marker says it was adopted, and from then on the legacy key is
 * never consulted for it, so a `removeItem` stays removed. The legacy key itself is left untouched (copied, not
 * moved): the built-in screen still reads and writes it while both exist, and the two copies diverge from the adoption on.
 */
export interface KitHubStorageLegacy {
  readonly namespace: string
  readonly key: string
  /** The legacy storage key of one hub's copy. */
  readonly legacyKeyOf: (serverId: string) => string
}

/** The marker that a legacy entry was adopted (or deliberately removed): its own key, so no app key can collide with it. */
function adoptedMarkerKey(serverId: string, namespace: string, key: string): string {
  return `${KIT_HUB_STORAGE_KEY_PREFIX}legacy-adopted:${[serverId, namespace, key].map(encodeURIComponent).join(':')}`
}

/**
 * One queue per storage key, shared by every store instance in the process (a hook re-creates its store on every hub
 * or namespace change): reads, writes and removes of one key run one after another, so a write that lands during the
 * first read's adoption is applied after it and wins.
 */
const queues = new Map<string, Promise<unknown>>()

function serialised<T>(storageKey: string, run: () => Promise<T>): Promise<T> {
  const tail = queues.get(storageKey) ?? Promise.resolve()
  const result = tail.then(run, run)
  const next = result.catch(() => undefined)
  queues.set(storageKey, next)
  void next.then(() => {
    if (queues.get(storageKey) === next) queues.delete(storageKey)
  })
  return result
}

export function createKitHubStorage(kv: KvStore, serverId: string | null, namespace: string, legacy: readonly KitHubStorageLegacy[] = []): KitStorage {
  const keyOf = (key: string): string => {
    if (serverId === null) throw new Error('kit hub storage is not ready: the hub is not known yet')
    if (namespace === '' || key === '') throw new Error('kit hub storage needs a namespace and a key')
    return kitHubStorageKey(serverId, namespace, key)
  }
  const legacyOf = (key: string): KitHubStorageLegacy | undefined => legacy.find((entry) => entry.namespace === namespace && entry.key === key)
  return {
    ready: serverId !== null,
    getItem: async (key) => {
      const storageKey = keyOf(key)
      return serialised(storageKey, async () => {
        const own = await kv.getItem(storageKey)
        const old = legacyOf(key)
        if (own !== null || serverId === null || old === undefined) return own
        const marker = adoptedMarkerKey(serverId, namespace, key)
        if ((await kv.getItem(marker)) !== null) return null
        const value = await kv.getItem(old.legacyKeyOf(serverId))
        if (value === null) return null
        // The value first, the marker second: a kill in between leaves the value, never a marker with nothing behind it.
        await kv.setItem(storageKey, value)
        await kv.setItem(marker, '1')
        return value
      })
    },
    setItem: async (key, value) => {
      const storageKey = keyOf(key)
      return serialised(storageKey, () => kv.setItem(storageKey, value))
    },
    removeItem: async (key) => {
      const storageKey = keyOf(key)
      return serialised(storageKey, async () => {
        // The marker first, the value second: a kill in between leaves the entry gone for good, never the legacy copy back.
        if (serverId !== null && legacyOf(key) !== undefined) await kv.setItem(adoptedMarkerKey(serverId, namespace, key), '1')
        await kv.removeItem(storageKey)
      })
    },
  }
}
