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
import { WidgetDesignSchema } from '@dominevo/types/client'
import type { WidgetDesign } from '@dominevo/types'
import { log } from '../lib/logger.js'
import { createRawListStore } from './raw-list-store.js'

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
      valid.push(parsed.data)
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

const list = createRawListStore(WIDGET_DESIGNS_STORAGE_KEY)

/** `setDesigns` is the designer's save: the list as the operator left it, pushed to the hub by the account sync. */
export const useWidgetDesignsStore = list.useStore

/** One hub's cached value, or `undefined` when it has none. */
export const readCachedWidgetDesigns = list.readCached
