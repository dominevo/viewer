/**
 * The hand-off of the widget designs to the native widgets (planning#1353).
 *
 * What goes to `writeWidgetDesigns` is the published `WidgetDesignList` v1, built
 * from the hub's value one design at a time (`validDesigns`, `WidgetDesignSchema`):
 * a design this build cannot draw is left out and logged, never sent, and the
 * list is validated once more with `WidgetDesignListSchema` right before native.
 * The account value itself is never trimmed (see `widget-designs-store.ts`).
 */
import { WidgetDesignListSchema } from '@dominevo/types/client'
import { log } from '../lib/logger.js'
import { validDesigns } from '../store/widget-designs-store.js'

export type NativeDesignWriter = (json: string, hubKey: string | null) => Promise<void>

/** The JSON native decodes: the valid designs of the hub's `raw` value. */
export function widgetDesignsJson(raw: unknown): string | null {
  const parsed = WidgetDesignListSchema.safeParse({ designs: validDesigns(raw).designs })
  return parsed.success ? JSON.stringify(parsed.data) : null
}

/** Write the valid designs for `hubKey`; resolves false when native refused. */
export async function writeWidgetDesignsToNative(raw: unknown, hubKey: string, write: NativeDesignWriter): Promise<boolean> {
  const json = widgetDesignsJson(raw)
  if (json === null) {
    log.warn('app', 'widget designs are not a valid list; native keeps the last good one')
    return false
  }
  try {
    await write(json, hubKey)
    return true
  } catch (err) {
    log.warn('app', 'widget designs write failed', { error: err instanceof Error ? err.message : String(err) })
    return false
  }
}
