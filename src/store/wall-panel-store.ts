/**
 * wall-panel-store — the Wall timeline panel's size, per DEVICE and per
 * orientation (planning#1258). Device level: it follows the screen, not the
 * account (`storage-levels.ts`).
 */
import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { log } from '../lib/logger.js'
import { parseWallPanelSizes, type WallPanelSizes } from '../grid/wall-panel-size.js'
import type { Orientation } from './grid-tile-sizes.js'

export const WALL_PANEL_STORAGE_KEY = '@dominevo/v2/wall-panel'

interface WallPanelState {
  readonly sizes: WallPanelSizes
  readonly hydrated: boolean
  hydrate: () => Promise<void>
  setSize: (orientation: Orientation, size: number) => void
}

export const useWallPanelStore = create<WallPanelState>((set, get) => ({
  sizes: {},
  hydrated: false,
  hydrate: async () => {
    if (get().hydrated) return
    try {
      set({ sizes: parseWallPanelSizes(await AsyncStorage.getItem(WALL_PANEL_STORAGE_KEY)), hydrated: true })
    } catch (e) {
      log.error('grids', 'wall-panel hydrate failed', { error: e instanceof Error ? e.message : String(e) })
      set({ hydrated: true })
    }
  },
  setSize: (orientation, size) => {
    const sizes = { ...get().sizes, [orientation]: size }
    set({ sizes })
    AsyncStorage.setItem(WALL_PANEL_STORAGE_KEY, JSON.stringify(sizes)).catch((e: unknown) =>
      log.error('grids', 'wall-panel persist failed', { error: e instanceof Error ? e.message : String(e) }),
    )
  },
}))
