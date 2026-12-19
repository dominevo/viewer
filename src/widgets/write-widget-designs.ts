/**
 * The hand-off of the widget designs to the native widgets (planning#1353).
 *
 * What goes to `writeWidgetDesigns` is the published `WidgetDesignList` v1 as
 * the hub keeps it, serialised from the PARSED value: the list is validated with
 * `WidgetDesignListSchema` here, at the last boundary before native, so a list
 * that skipped the store's own parse can never reach the App Group file.
 */
import { WidgetDesignListSchema } from '@dominevo/types/client'
import { log } from '../lib/logger.js'

export type NativeDesignWriter = (json: string, hubKey: string | null) => Promise<void>

/** The JSON native decodes, or `null` when `designs` is not a valid list. */
export function widgetDesignsJson(designs: unknown): string | null {
  const parsed = WidgetDesignListSchema.safeParse({ designs })
  return parsed.success ? JSON.stringify(parsed.data) : null
}

/** Write the designs for `hubKey`; resolves false when they were invalid or native refused. */
export async function writeWidgetDesignsToNative(
  designs: unknown,
  hubKey: string,
  write: NativeDesignWriter,
): Promise<boolean> {
  const json = widgetDesignsJson(designs)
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
