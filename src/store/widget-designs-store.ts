/**
 * widget-designs-store — the widget designs the operator composed, the list the
 * phone's widgets draw (planning#1353).
 *
 * ACCOUNT level, one cached copy per hub (`scopedStorageKey`), synced by
 * `account/account-settings-sync.ts` as the `viewer.widgets` namespace
 * (`WIDGETS_PREFERENCE_NAMESPACE`). The shape is the hub's published
 * `WidgetDesignList`: it is validated here with `WidgetDesignListSchema`
 * whatever put it there (the account, the cache), never mirrored by hand.
 *
 * An invalid list is NOT adopted: the last valid one stays, so a hub that
 * speaks a newer design version never blanks the widgets of an older app.
 */
import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { WidgetDesignListSchema, type WidgetDesign } from '@dominevo/types/client'
import { log } from '../lib/logger.js'
import { onServerScopeChange, scopedStorageKey, whenServerScoped } from './server-scope.js'

/** Base key; an ACCOUNT setting, so one cached copy per hub. */
export const WIDGET_DESIGNS_STORAGE_KEY = 'dominevo.v2.widget-designs'

export const WIDGET_DESIGNS_DEFAULTS: readonly WidgetDesign[] = Object.freeze([])

/**
 * The designs of a stored or received list, or `null` when it is not a valid
 * `WidgetDesignList`. The list is the namespace value `{ designs }`; the
 * account hands the `designs` section, the cache stores the same array.
 */
export function parseWidgetDesigns(raw: unknown): readonly WidgetDesign[] | null {
  const parsed = WidgetDesignListSchema.safeParse({ designs: raw })
  return parsed.success ? parsed.data.designs : null
}

interface WidgetDesignsState {
  readonly designs: readonly WidgetDesign[]
  readonly hydrated: boolean
  /** The hub `designs` belong to; `null` before the first load. */
  readonly serverId: string | null
  hydrate: () => Promise<void>
  /** Adopt a list from the account (validated here). */
  applyAccount: (raw: unknown) => void
}

function persist(serverId: string | null, designs: readonly WidgetDesign[]): void {
  if (serverId === null) return
  const key = scopedStorageKey(WIDGET_DESIGNS_STORAGE_KEY, serverId)
  const write = designs.length === 0 ? AsyncStorage.removeItem(key) : AsyncStorage.setItem(key, JSON.stringify(designs))
  void write.catch(() => {})
}

async function readScoped(serverId: string): Promise<readonly WidgetDesign[]> {
  try {
    const raw = await AsyncStorage.getItem(scopedStorageKey(WIDGET_DESIGNS_STORAGE_KEY, serverId))
    return (raw ? parseWidgetDesigns(JSON.parse(raw)) : null) ?? WIDGET_DESIGNS_DEFAULTS
  } catch {
    return WIDGET_DESIGNS_DEFAULTS
  }
}

export const useWidgetDesignsStore = create<WidgetDesignsState>((set, get) => ({
  designs: WIDGET_DESIGNS_DEFAULTS,
  hydrated: false,
  serverId: null,
  hydrate: async () => {
    if (get().hydrated) return
    const serverId = await whenServerScoped()
    const designs = await readScoped(serverId)
    if (get().hydrated) return
    set({ designs, serverId, hydrated: true })
  },
  applyAccount: (raw) => {
    const designs = parseWidgetDesigns(raw)
    if (designs === null) {
      log.warn('app', 'widget designs from the account are not a valid list; keeping the last valid one')
      return
    }
    set({ designs })
    persist(get().serverId, designs)
  },
}))

onServerScopeChange((serverId) => {
  void readScoped(serverId).then((designs) => useWidgetDesignsStore.setState({ designs, serverId, hydrated: true }))
})
