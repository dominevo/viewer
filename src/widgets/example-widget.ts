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
import { planSave } from './designer/widget-save.js'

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
  /** The hub the sync state describes (`AccountSyncStatus.syncedFor`): a `synced` of another hub answers nothing here. */
  readonly syncedFor: string | undefined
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
export function hubAnsweredNoDesigns(input: Pick<ExampleInput, 'hubKey' | 'scopedTo' | 'raw' | 'syncState' | 'syncedFor'>): ExampleSkipReason | null {
  if (input.hubKey === null) return 'no-hub'
  if (input.scopedTo !== input.hubKey) return 'not-hydrated'
  if (input.raw !== undefined) return 'designs-exist'
  if (input.syncState !== 'synced' || input.syncedFor !== input.hubKey) return 'hub-not-answered'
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

/** Whether a tap can act on the device (a light, a cover…): only such a device earns a control with a primary action. */
export function hasPrimaryAction(device: DeviceSearchItem): boolean {
  return CONTROLLABLE_TYPES.includes(device.type)
}

/**
 * The example's draft on the Home Screen over the device's first value: a control (tap acts) when the device has a
 * primary action, else a value (tap opens the device), so the example never promises an action the device lacks.
 */
export function exampleDraft(device: DeviceSearchItem, name: string): WidgetDraft {
  const value = device.values[0]
  const binding = bindingOf(value === undefined ? { deviceId: device.id } : { deviceId: device.id, cap: value.cap, path: value.path })
  return { ...newDraft(EXAMPLE_WIDGET_ID, 'home', hasPrimaryAction(device) ? 'control' : 'value'), name, bindings: [binding] }
}

/** What the seeder remembers between renders: the hub it seeded and the last reason it reported. */
export interface ExampleMemo {
  seededFor: string | null
  lastReason: string | null
}

export interface ExampleSeedPorts {
  /** The designs store's value right now (read again at the write: it may have changed since the render). */
  readonly rawNow: () => unknown
  readonly write: (list: readonly unknown[]) => void
  readonly nameOf: (deviceName: string) => string
  readonly say: (message: string, data: { readonly reason?: string }, deviceId?: number) => void
}

/** One look at the world: seeds the example when the decision says so, reports why not otherwise. */
export function attemptExampleSeed(input: ExampleInput, memo: ExampleMemo, ports: ExampleSeedPorts): void {
  if (input.hubKey === null || memo.seededFor === input.hubKey) return
  const decision = decideExample(input)
  if (decision.kind === 'skip') {
    // One line per change of reason, never one per render.
    if (memo.lastReason !== decision.reason) ports.say('example widget not seeded', { reason: decision.reason })
    memo.lastReason = decision.reason
    return
  }
  const raw = ports.rawNow()
  const plan = planSave(raw, raw === undefined, exampleDraft(decision.device, ports.nameOf(decision.device.name)))
  if (raw !== undefined || plan.kind !== 'ok') {
    ports.say('example widget not seeded', { reason: raw !== undefined ? 'designs-exist' : plan.kind })
    return
  }
  memo.seededFor = input.hubKey
  ports.write(plan.list)
  ports.say('example widget seeded', {}, decision.device.id)
}
