/**
 * A list an account section keeps LOSSLESS (planning#1353, planning#1667): `raw` is the hub's value exactly as
 * received, so the sync engine never writes an older or trimmed list over a newer one. ACCOUNT level, one cached copy
 * per hub (`scopedStorageKey`). Reading what a build understands of it is the caller's.
 */
import { create, type StoreApi, type UseBoundStore } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { log } from '../lib/logger.js'
import { onServerScopeChange, scopedStorageKey, whenServerScoped } from './server-scope.js'

export interface RawListState {
  /** The hub's value exactly as received; `undefined` until a row (or a cache) says something. */
  readonly raw: unknown
  readonly hydrated: boolean
  /** The hub `raw` belongs to; `null` before the first load. */
  readonly serverId: string | null
  hydrate: () => Promise<void>
  /** Adopt the hub's value, unchanged. */
  applyAccount: (raw: unknown) => void
  /** A local edit: the list as the operator left it, which the account sync pushes to the hub. */
  setDesigns: (designs: readonly unknown[]) => void
}

export interface RawListStore {
  readonly useStore: UseBoundStore<StoreApi<RawListState>>
  /** One hub's cached value, or `undefined` when it has none. */
  readonly readCached: (serverId: string) => Promise<unknown>
}

export function createRawListStore(storageKey: string): RawListStore {
  const persist = (serverId: string | null, raw: unknown): void => {
    if (serverId === null) return
    const key = scopedStorageKey(storageKey, serverId)
    const write = raw === undefined ? AsyncStorage.removeItem(key) : AsyncStorage.setItem(key, JSON.stringify(raw))
    void write.catch((err: unknown) => {
      log.warn('app', 'a list was not kept on this device', { list: storageKey, error: err instanceof Error ? err.message : String(err) })
    })
  }

  const readCached = async (serverId: string): Promise<unknown> => {
    try {
      const text = await AsyncStorage.getItem(scopedStorageKey(storageKey, serverId))
      if (text === null) return undefined
      const parsed: unknown = JSON.parse(text)
      return parsed
    } catch {
      return undefined
    }
  }

  const useStore = create<RawListState>((set, get) => ({
    raw: undefined,
    hydrated: false,
    serverId: null,
    hydrate: async () => {
      if (get().hydrated) return
      const serverId = await whenServerScoped()
      const raw = await readCached(serverId)
      if (get().hydrated) return
      set({ raw, serverId, hydrated: true })
    },
    applyAccount: (raw) => {
      set({ raw })
      persist(get().serverId, raw)
    },
    setDesigns: (designs) => {
      set({ raw: designs })
      persist(get().serverId, designs)
    },
  }))

  onServerScopeChange((serverId) => {
    void readCached(serverId).then((raw) => useStore.setState({ raw, serverId, hydrated: true }))
  })

  return { useStore, readCached }
}
