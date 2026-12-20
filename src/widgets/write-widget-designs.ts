/**
 * The hand-off of the widget designs to the native widgets (planning#1353).
 *
 * What goes to `writeWidgetDesigns` is the `{ designs }` list of `WidgetDesign` v2
 * documents (planning#1399), built from the hub's value one design at a time
 * (`validDesigns`): a design this build cannot read is left out and logged, never
 * sent. Native decodes each element leniently on its own.
 * The account value itself is never trimmed (see `widget-designs-store.ts`).
 */
import { log } from '../lib/logger.js'
import { validDesigns } from '../store/widget-designs-store.js'

export type NativeDesignWriter = (json: string, hubKey: string | null) => Promise<void>

/** The JSON native decodes: the valid designs of the hub's `raw` value. */
export function widgetDesignsJson(raw: unknown): string {
  return JSON.stringify({ designs: validDesigns(raw).designs })
}

/** Write the valid designs for `hubKey` (`null`: the legacy slot); resolves false when native refused. */
export async function writeWidgetDesignsToNative(raw: unknown, hubKey: string | null, write: NativeDesignWriter): Promise<boolean> {
  try {
    await write(widgetDesignsJson(raw), hubKey)
    return true
  } catch (err) {
    log.warn('app', 'widget designs write failed', { error: err instanceof Error ? err.message : String(err) })
    return false
  }
}
