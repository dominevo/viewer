/**
 * The hand-off of the widget designs to the native widgets (planning#1353).
 *
 * What goes to `writeWidgetDesigns` is the `{ designs }` list of `WidgetDesign` v2
 * documents (planning#1399), built from the hub's value one design at a time
 * (`validDesigns`): a design this build cannot read is left out and logged, never
 * sent. Native decodes each element leniently on its own.
 * The system widgets are a list of their own (`system-widgets-store.ts`) and join it here (planning#1667).
 * The account value itself is never trimmed (see `widget-designs-store.ts`).
 */
import { log } from '../lib/logger.js'
import { validDesigns } from '../store/widget-designs-store.js'
import { systemDesignOf, systemDraftsOf } from './system/system-widget.js'

export type NativeDesignWriter = (json: string, hubKey: string | null) => Promise<void>

/** The JSON native decodes: the valid designs of the hub's `raw` value, then the system widgets this build can draw. */
export function widgetDesignsJson(raw: unknown, system?: unknown): string {
  return JSON.stringify({ designs: [...validDesigns(raw).designs, ...systemDraftsOf(system).map(systemDesignOf)] })
}

/** Write both lists for `hubKey` (`null`: the legacy slot); resolves false when native refused. */
export async function writeWidgetDesignsToNative(raw: unknown, hubKey: string | null, write: NativeDesignWriter, system?: unknown): Promise<boolean> {
  const left = (Array.isArray(system) ? system.length : 0) - systemDraftsOf(system).length
  if (left > 0) log.warn('app', 'system widgets this build cannot draw were left out', { dropped: left })
  try {
    await write(widgetDesignsJson(raw, system), hubKey)
    return true
  } catch (err) {
    log.warn('app', 'widget designs write failed', { error: err instanceof Error ? err.message : String(err) })
    return false
  }
}
