/**
 * widget-designs-store — the widget designs the operator composed, the list the
 * phone's widgets draw (planning#1353).
 *
 * ACCOUNT level, one cached copy per hub (`scopedStorageKey`), synced by
 * `account/account-settings-sync.ts` as the `viewer.widgets` namespace
 * (`WIDGETS_PREFERENCE_NAMESPACE`). Each entry is a `WidgetDesign` v2 (planning#1399).
 *
 * LOSSLESS: `raw` keeps the hub's `designs` value exactly as received and `read` returns it
 * untouched. The designer (`widgets/designer`) is the only author: it replaces ONE entry and
 * leaves every other entry as it was (`setDesigns`), so the sync engine never writes an
 * older or trimmed list over a newer one (a 65th design, a design of a version this
 * build does not know). Filtering to what this
 * build can draw happens only on the way to native (`validDesigns`).
 */
import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { WidgetDesignSchema } from '@dominevo/types/client'
import type { WidgetDesign } from '@dominevo/types'
import { log } from '../lib/logger.js'
import { onServerScopeChange, scopedStorageKey, whenServerScoped } from './server-scope.js'

/** Base key; an ACCOUNT setting, so one cached copy per hub. */
export const WIDGET_DESIGNS_STORAGE_KEY = 'dominevo.v2.widget-designs'

/** The most designs one list holds. */
// The hub publishes this bound only inside WidgetDesignListSchema (`.max(64)`), not as a constant.
export const WIDGET_DESIGNS_MAX = 64

export const NO_WIDGET_DESIGNS: readonly WidgetDesign[] = Object.freeze([])

export interface ValidDesigns {
  readonly designs: readonly WidgetDesign[]
  /** How many entries of the raw value this build cannot draw. */
  readonly dropped: number
}

const WIDGET_PLACE_NAMES: ReadonlySet<unknown> = new Set(['home', 'lock', 'watch'])

/**
 * The published schema this build parses with does not know `place` yet and would strip it, but native drops a design
 * without one: carry it over from the raw entry (the one field read outside the schema). Remove this copy-back when the published `@dominevo/types` WidgetDesign schema carries `place` (the server's planning#1412 (e)); `write-widget-designs.spec.ts` fails without it until then.
 */
function withPlace(design: WidgetDesign, raw: unknown): WidgetDesign {
  const place = typeof raw === 'object' && raw !== null && 'place' in raw ? raw.place : undefined
  if (!WIDGET_PLACE_NAMES.has(place)) return design
  const placed = { ...design, place }
  return placed
}

/** The designs of `raw` that the v2 envelope accepts; the rest are counted, never fatal. */
export function validDesigns(raw: unknown): ValidDesigns {
  if (raw === undefined) return { designs: NO_WIDGET_DESIGNS, dropped: 0 }
  if (!Array.isArray(raw)) return { designs: NO_WIDGET_DESIGNS, dropped: 1 }
  const valid: WidgetDesign[] = []
  const reasons = new Set<string>()
  for (const entry of raw) {
    const parsed = WidgetDesignSchema.safeParse(entry)
    if (!parsed.success) {
      reasons.add(parsed.error.issues[0]?.path.join('.') || 'shape')
    } else if (valid.length < WIDGET_DESIGNS_MAX) {
      valid.push(withPlace(parsed.data, entry))
    } else {
      reasons.add('over the list limit')
    }
  }
  const dropped = raw.length - valid.length
  if (dropped > 0) {
    log.warn('app', 'widget designs this build cannot draw were left out', { dropped, of: raw.length, reasons: [...reasons] })
  }
  return { designs: valid, dropped }
}

interface WidgetDesignsState {
  /** The hub's `designs` value exactly as received; `undefined` until a row (or a cache) says something. */
  readonly raw: unknown
  readonly hydrated: boolean
  /** The hub `raw` belongs to; `null` before the first load. */
  readonly serverId: string | null
  hydrate: () => Promise<void>
  /** Adopt the hub's value, unchanged. */
  applyAccount: (raw: unknown) => void
  /** The designer's save: the list as the operator left it. A local edit, so the account sync pushes it to the hub. */
  setDesigns: (designs: readonly unknown[]) => void
}

function persist(serverId: string | null, raw: unknown): void {
  if (serverId === null) return
  const key = scopedStorageKey(WIDGET_DESIGNS_STORAGE_KEY, serverId)
  const write = raw === undefined ? AsyncStorage.removeItem(key) : AsyncStorage.setItem(key, JSON.stringify(raw))
  void write.catch(() => {})
}

/** One hub's cached value, or `undefined` when it has none. */
export async function readCachedWidgetDesigns(serverId: string): Promise<unknown> {
  try {
    const text = await AsyncStorage.getItem(scopedStorageKey(WIDGET_DESIGNS_STORAGE_KEY, serverId))
    if (text === null) return undefined
    const parsed: unknown = JSON.parse(text)
    return parsed
  } catch {
    return undefined
  }
}

export const useWidgetDesignsStore = create<WidgetDesignsState>((set, get) => ({
  raw: undefined,
  hydrated: false,
  serverId: null,
  hydrate: async () => {
    if (get().hydrated) return
    const serverId = await whenServerScoped()
    const raw = await readCachedWidgetDesigns(serverId)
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
  void readCachedWidgetDesigns(serverId).then((raw) => useWidgetDesignsStore.setState({ raw, serverId, hydrated: true }))
})
