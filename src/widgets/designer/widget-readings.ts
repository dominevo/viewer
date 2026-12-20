/**
 * The live readings the designer's preview draws, taken from the resolved devices. Pure — no React.
 */
import {
  valueKey,
  type PickedValue,
} from '../../components/device-value-picker/device-value-picker-model.js'
import type { DeviceSearchItem } from '@dominevo/types'
import { OPENS_DEVICE_TYPES } from './widget-design-rules.js'
import { pickedOf, type DraftBinding, type WidgetDraft } from './widget-draft.js'
import type { PreviewReadings } from './preview-content.js'

/** The key a binding's reading is stored under. */
export function bindingKey(binding: DraftBinding): string {
  return valueKey(pickedOf(binding))
}

/** Every binding a draft reads: its values and a gauge's device ends. */
export function readBindingsOf(draft: WidgetDraft): readonly DraftBinding[] {
  const ends = [draft.rangeMin, draft.rangeMax, ...draft.zones].flatMap((end) => (end.kind === 'device' && end.binding !== null ? [end.binding] : []))
  return [...draft.bindings, ...(draft.type === 'gauge' ? ends : [])]
}

function readingOfPick(picked: PickedValue, item: DeviceSearchItem | undefined): string | null {
  if (item === undefined) return null
  const option = picked.cap === undefined ? undefined : item.values.find((v) => v.cap === picked.cap && v.path === picked.path)
  const sole = item.values.length === 1 ? item.values[0] : undefined
  return (option ?? sole)?.reading ?? null
}

/** The readings of a draft's bindings; a value the hub did not answer is `null`, never a made-up number. */
export function readingsOf(draft: WidgetDraft, byId: ReadonlyMap<number, DeviceSearchItem>): PreviewReadings {
  return new Map(readBindingsOf(draft).map((binding) => [bindingKey(binding), readingOfPick(pickedOf(binding), byId.get(binding.deviceId))]))
}

/** Whether a primary-action tap on this draft's device only opens the device (a lock or an alarm panel: phase A rule). */
export function tapOpensDevice(draft: WidgetDraft, byId: ReadonlyMap<number, DeviceSearchItem>): boolean {
  if (draft.tap !== 'primary-action') return false
  const first = draft.bindings[0]
  const item = first === undefined ? undefined : byId.get(first.deviceId)
  return item !== undefined && OPENS_DEVICE_TYPES.includes(item.type)
}
