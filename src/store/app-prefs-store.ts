/**
 * app-prefs-store — the order and the hidden set of the shell's apps (planning#1238), persisted.
 *
 * An ACCOUNT setting (`viewer.app` → `appPrefs`): one cached copy per hub (`scopedStorageKey`),
 * synced by `account/account-settings-sync.ts`. The rules are in `apps/app-prefs.ts`; this is only
 * the store. A value equal to the defaults stores nothing.
 */
import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { APP_PREFS_DEFAULTS, isDefaultAppPrefs, parseAppPrefs, type AppPrefs } from '../apps/app-prefs.js'
import { onServerScopeChange, scopedStorageKey, whenServerScoped } from './server-scope.js'

export const APP_PREFS_STORAGE_KEY = 'dominevo.v2.app-prefs'

interface AppPrefsState {
  readonly prefs: AppPrefs
  readonly hydrated: boolean
  /** The hub `prefs` belongs to; `null` before the first load. */
  readonly serverId: string | null
  hydrate: () => Promise<void>
  setPrefs: (prefs: AppPrefs) => void
  reset: () => void
  /** Adopt a value from the account (validated here). */
  applyAccount: (raw: unknown) => void
}

function persist(serverId: string | null, prefs: AppPrefs): void {
  if (serverId === null) return
  const key = scopedStorageKey(APP_PREFS_STORAGE_KEY, serverId)
  const write = isDefaultAppPrefs(prefs) ? AsyncStorage.removeItem(key) : AsyncStorage.setItem(key, JSON.stringify(prefs))
  void write.catch(() => {})
}

async function readScoped(serverId: string): Promise<AppPrefs> {
  try {
    const raw = await AsyncStorage.getItem(scopedStorageKey(APP_PREFS_STORAGE_KEY, serverId))
    return raw ? parseAppPrefs(JSON.parse(raw)) : APP_PREFS_DEFAULTS
  } catch {
    return APP_PREFS_DEFAULTS
  }
}

export const useAppPrefsStore = create<AppPrefsState>((set, get) => ({
  prefs: APP_PREFS_DEFAULTS,
  hydrated: false,
  serverId: null,
  hydrate: async () => {
    if (get().hydrated) return
    const serverId = await whenServerScoped()
    const prefs = await readScoped(serverId)
    if (get().hydrated) return
    set({ prefs, serverId, hydrated: true })
  },
  setPrefs: (next) => {
    const prefs = parseAppPrefs(next)
    set({ prefs })
    persist(get().serverId, prefs)
  },
  reset: () => {
    set({ prefs: APP_PREFS_DEFAULTS })
    persist(get().serverId, APP_PREFS_DEFAULTS)
  },
  applyAccount: (raw) => {
    const prefs = parseAppPrefs(raw)
    set({ prefs })
    persist(get().serverId, prefs)
  },
}))

onServerScopeChange((serverId) => {
  void readScoped(serverId).then((prefs) => useAppPrefsStore.setState({ prefs, serverId, hydrated: true }))
})
