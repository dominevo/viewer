/**
 * The example design (planning#1353): a hub that has never had a widget designed gets one, so the iPhone widget is
 * testable without composing a design first. Pure — the seeder component asks, this decides.
 *
 * The MARKER is the account row itself. The designs list is `undefined` until something writes it, and every write
 * after that (the example, a design of the operator's, a delete down to nothing) is an ARRAY, which the account sync
 * carries to every device. So "never written" is exactly `raw === undefined`, deleting the example leaves `[]` and
 * never brings it back, and a second device that pulls after the first one seeded sees the list and seeds nothing.
 * The example has a fixed id, so two devices that seed before either pushed write the same entry and the sync's
 * per-field merge leaves one design.
 */
import type { DeviceSearchItem } from '@dominevo/types'
import type { AccountSyncState } from '../account/account-settings-sync.js'
import { bindingOf, newDraft, type WidgetDraft } from './designer/widget-draft.js'

/** The id of the example design: fixed, so concurrent seeds are one entry. */
export const EXAMPLE_WIDGET_ID = 'wexample'

/** Device types a tap can act on, tried before any other readable device. */
const CONTROLLABLE_TYPES: readonly string[] = ['light', 'switch', 'cover', 'climate', 'siren', 'button', 'script']

export type ExampleSkipReason =
  | 'no-hub'
  | 'not-hydrated'
  | 'hub-not-answered'
  | 'designs-exist'
  | 'devices-not-answered'
  | 'no-devices'

export interface ExampleInput {
  readonly hubKey: string | null
  /** The hub the designs store's value belongs to (`null` until it loaded). */
  readonly scopedTo: string | null
  readonly raw: unknown
  readonly syncState: AccountSyncState
  /** `undefined` until the device search answered; a failed one stays `undefined`. */
  readonly devices: readonly DeviceSearchItem[] | undefined
}

export type ExampleDecision =
  | { readonly kind: 'seed'; readonly device: DeviceSearchItem }
  | { readonly kind: 'skip'; readonly reason: ExampleSkipReason }

/**
 * The hub answered and holds no designs row: the cache of THIS hub was read, the sync exchanged and agreed, and the
 * value is still absent. An unanswered pull (offline, not yet synced, local-only) is not "no designs" (D315).
 */
export function hubAnsweredNoDesigns(input: Pick<ExampleInput, 'hubKey' | 'scopedTo' | 'raw' | 'syncState'>): ExampleSkipReason | null {
  if (input.hubKey === null) return 'no-hub'
  if (input.scopedTo !== input.hubKey) return 'not-hydrated'
  if (input.raw !== undefined) return 'designs-exist'
  if (input.syncState !== 'synced') return 'hub-not-answered'
  return null
}

function seedable(item: DeviceSearchItem): boolean {
  return item.type !== 'camera' && item.online !== false && !item.disabled && item.values.length > 0
}

/** The lowest id among the controllable readable devices; else the lowest id among the readable ones; else `null`. */
export function exampleDeviceOf(items: readonly DeviceSearchItem[]): DeviceSearchItem | null {
  const readable = items.filter(seedable)
  const lowest = (list: readonly DeviceSearchItem[]): DeviceSearchItem | null =>
    list.reduce<DeviceSearchItem | null>((best, item) => (best === null || item.id < best.id ? item : best), null)
  return lowest(readable.filter((item) => CONTROLLABLE_TYPES.includes(item.type))) ?? lowest(readable)
}

export function decideExample(input: ExampleInput): ExampleDecision {
  const gate = hubAnsweredNoDesigns(input)
  if (gate !== null) return { kind: 'skip', reason: gate }
  if (input.devices === undefined) return { kind: 'skip', reason: 'devices-not-answered' }
  const device = exampleDeviceOf(input.devices)
  return device === null ? { kind: 'skip', reason: 'no-devices' } : { kind: 'seed', device }
}

/** The example's draft: the device-state template on the device's first value, the template's default tap. */
export function exampleDraft(device: DeviceSearchItem, name: string): WidgetDraft {
  const value = device.values[0]
  const binding = bindingOf(value === undefined ? { deviceId: device.id } : { deviceId: device.id, cap: value.cap, path: value.path })
  return { ...newDraft(EXAMPLE_WIDGET_ID), name, bindings: [binding] }
}
