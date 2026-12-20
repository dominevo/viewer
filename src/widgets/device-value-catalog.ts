/**
 * The values each device offers, for the iOS Devices widgets to lay out by themselves (planning#1418): a device with two
 * or more different measured quantities is drawn as a composite, in this order (native decides, by `quantity`).
 *
 * The list is the one the device-value picker draws (`DeviceSearchItem.values`, from `deviceManager.search`): the same
 * cap + path + label the design engine's `value` node reads through `deviceTiles.readValues`, so the widget asks the hub
 * nothing new. Pure: the reads live in `DeviceValueCatalogBridge`, the native hand-off is injected.
 */
import type { DeviceSearchItem } from '@dominevo/types'
import { log } from '../lib/logger.js'

/** One value of a device, as native reads it (`DeviceValueOption` in `Core/DeviceValueCatalog.swift`). */
export interface DeviceValueCatalogEntry {
  readonly id: string
  readonly cap: string
  readonly path: string
  readonly label: string
  readonly unit: string | null
  /** The measured quantity the hub declares for the field; null for a field that measures nothing. Native judges composite by it. */
  readonly quantity: string | null
}

export interface DeviceValueCatalog {
  readonly devices: Readonly<Record<string, readonly DeviceValueCatalogEntry[]>>
}

/** The most values one device offers: a camera's status schema can hold dozens, a picker of that length is not one. */
export const DEVICE_VALUES_MAX = 40

/** The id a configuration keeps for a value: stable across label changes, never shown. */
export function deviceValueId(cap: string, path: string): string {
  return `${cap}|${path}`
}

/** Devices with no value are left out: their widget shows the tile's own value. */
export function buildDeviceValueCatalog(items: readonly DeviceSearchItem[]): DeviceValueCatalog {
  const devices: Record<string, readonly DeviceValueCatalogEntry[]> = {}
  for (const item of items) {
    if (!item.compatible) continue
    const seen = new Set<string>()
    const entries: DeviceValueCatalogEntry[] = []
    for (const value of item.values) {
      const id = deviceValueId(value.cap, value.path)
      if (seen.has(id) || value.label === '') continue
      seen.add(id)
      entries.push({ id, cap: value.cap, path: value.path, label: value.label, unit: value.unit ?? null, quantity: value.quantity ?? null })
    }
    if (entries.length > 0) devices[String(item.id)] = entries.slice(0, DEVICE_VALUES_MAX)
  }
  return { devices }
}

export type NativeCatalogWriter = (json: string, hubKey: string | null) => Promise<void>

/** Hand native the catalogue of `items` for `hubKey` (`null`: the legacy slot); resolves false when native refused. */
export async function writeDeviceValueCatalogToNative(
  items: readonly DeviceSearchItem[],
  hubKey: string | null,
  write: NativeCatalogWriter,
): Promise<boolean> {
  try {
    await write(JSON.stringify(buildDeviceValueCatalog(items)), hubKey)
    return true
  } catch (err) {
    log.warn('app', 'device value catalog write failed', { error: err instanceof Error ? err.message : String(err) })
    return false
  }
}
