/**
 * wall-last-grid-store — the grid the Wall was last showing, per device and hub.
 *
 * The Wall reopens on the last grid selected (planning#1199). It is a device
 * fact (a tablet in the hall and a phone in a pocket want different grids) and
 * per hub, because a saved grid's key (`g:<id>`) and an area's (`a:<id>`) name
 * that hub's things. The value is a `WallGridKey`; whether it still resolves is
 * `resolveWallSelection`'s question, not this store's.
 */
import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'

import { log } from '../lib/logger.js'
import { onServerScopeChange, scopedStorageKey, whenServerScoped } from './server-scope.js'

/** AsyncStorage base key; each hub's copy lives at `<key>@<serverId>`. */
export const WALL_LAST_GRID_STORAGE_KEY = '@dominevo/v2/wall-last-grid'

/** A stored value, or `null` when it is not a usable key. */
export function parseWallLastGrid(raw: string | null): string | null {
  if (raw === null) return null
  const key = raw.trim()
  return key.length > 0 && key.length <= 200 ? key : null
}

interface WallLastGridState {
  /** The last grid key, once read; `null` = none remembered. */
  readonly key: string | null
  /** True once storage answered for the bound hub; before that `key` means nothing. */
  readonly hydrated: boolean
  readonly serverId: string | null
  hydrate: () => Promise<void>
  remember: (key: string) => void
  /** Drop the memory when it names `key` (a grid that no longer exists). */
  forget: (key: string) => void
}

function persist(serverId: string | null, key: string): void {
  if (serverId === null) return
  void AsyncStorage.setItem(scopedStorageKey(WALL_LAST_GRID_STORAGE_KEY, serverId), key).catch((e: unknown) => {
    log.error('grids', 'wall last grid persist failed', { error: e instanceof Error ? e.message : String(e) })
  })
}

export const useWallLastGridStore = create<WallLastGridState>((set, get) => ({
  key: null,
  hydrated: false,
  serverId: null,

  hydrate: async () => {
    if (get().hydrated) return
    try {
      const serverId = await whenServerScoped()
      if (get().hydrated) return
      const raw = await AsyncStorage.getItem(scopedStorageKey(WALL_LAST_GRID_STORAGE_KEY, serverId))
      set({ key: parseWallLastGrid(raw), serverId, hydrated: true })
    } catch (e) {
      log.error('grids', 'wall last grid hydrate failed', { error: e instanceof Error ? e.message : String(e) })
      set({ hydrated: true })
    }
  },

  remember: (key) => {
    if (get().key === key) return
    set({ key })
    persist(get().serverId, key)
  },

  forget: (key) => {
    if (get().key !== key) return
    set({ key: null })
    const serverId = get().serverId
    if (serverId === null) return
    void AsyncStorage.removeItem(scopedStorageKey(WALL_LAST_GRID_STORAGE_KEY, serverId)).catch((e: unknown) => {
      log.error('grids', 'wall last grid forget failed', { error: e instanceof Error ? e.message : String(e) })
    })
  },
}))

// A hub switch reads that hub's last grid.
onServerScopeChange((serverId) => {
  void AsyncStorage.getItem(scopedStorageKey(WALL_LAST_GRID_STORAGE_KEY, serverId))
    .catch(() => null)
    .then((raw) => useWallLastGridStore.setState({ key: parseWallLastGrid(raw), serverId, hydrated: true }))
})
