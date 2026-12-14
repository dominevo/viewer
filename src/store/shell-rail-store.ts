/**
 * shell-rail-store — is the shell rail expanded (icon + name) or collapsed (icon + label under it)?
 * A choice about THIS screen, so it lives at the device level and never travels with the account.
 * Absent storage means collapsed.
 *
 * Every surface that subtracts the rail from the window reads `expanded` from here and hands it to
 * `shellRailFootprint`, so the width the rail draws and the width the others subtract cannot differ.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'

export const SHELL_RAIL_STORAGE_KEY = 'dominevo.v2.shell-rail'

/** Reads a stored blob; anything that is not `{ expanded: true }` is collapsed. */
export function parseShellRailExpanded(raw: unknown): boolean {
  return typeof raw === 'object' && raw !== null && 'expanded' in raw && raw.expanded === true
}

interface ShellRailState {
  readonly expanded: boolean
  readonly hydrated: boolean
  hydrate: () => Promise<void>
  setExpanded: (expanded: boolean) => void
  toggle: () => void
}

function persist(expanded: boolean): void {
  void AsyncStorage.setItem(SHELL_RAIL_STORAGE_KEY, JSON.stringify({ expanded })).catch(() => {})
}

/** What every surface asks: the stored choice, collapsed until it has been read. */
export const selectRailExpanded = (s: Pick<ShellRailState, 'expanded' | 'hydrated'>): boolean => s.hydrated && s.expanded

export const useShellRailStore = create<ShellRailState>((set, get) => ({
  expanded: false,
  hydrated: false,
  hydrate: async () => {
    if (get().hydrated) return
    try {
      const raw = await AsyncStorage.getItem(SHELL_RAIL_STORAGE_KEY)
      set({ expanded: raw ? parseShellRailExpanded(JSON.parse(raw)) : false, hydrated: true })
    } catch {
      set({ expanded: false, hydrated: true })
    }
  },
  setExpanded: (expanded) => {
    set({ expanded, hydrated: true })
    persist(expanded)
  },
  toggle: () => get().setExpanded(!get().expanded),
}))

// Read the choice as soon as the module loads, well before the shell mounts.
void useShellRailStore.getState().hydrate()
