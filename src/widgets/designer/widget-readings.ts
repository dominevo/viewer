/**
 * The live readings the designer's preview draws, taken from the resolved devices. Pure — no React.
 */
import {
  valueKey,
  type PickedValue,
} from '../../components/device-value-picker/device-value-picker-model.js'
import type { DeviceSearchItem, DeviceValueOption } from '@dominevo/types'
import { OPENS_DEVICE_TYPES } from './widget-design-rules.js'
import { pickedOf, type DraftBinding, type WidgetDraft } from './widget-draft.js'
import { splitReading, type PreviewReadings } from './preview-content.js'
import { convertShown } from './unit-scales.js'

/** The key a binding's reading is stored under. */
export function bindingKey(binding: DraftBinding): string {
  return valueKey(pickedOf(binding))
}

/** Every binding a draft reads: its values and a gauge's device ends. */
export function readBindingsOf(draft: WidgetDraft): readonly DraftBinding[] {
  const ends = [draft.rangeMin, draft.rangeMax, ...draft.zones].flatMap((end) => (end.kind === 'device' && end.binding !== null ? [end.binding] : []))
  return [...draft.bindings, ...(draft.type === 'gauge' ? ends : [])]
}

/** The value a pick points at, among those the hub answered for its device (a device with one value needs no path). */
export function optionOfPick(picked: PickedValue, item: DeviceSearchItem | undefined): DeviceValueOption | undefined {
  if (item === undefined) return undefined
  const option = picked.cap === undefined ? undefined : item.values.find((v) => v.cap === picked.cap && v.path === picked.path)
  return option ?? (item.values.length === 1 ? item.values[0] : undefined)
}

/** The hub's text in the unit the design asks for, with as many decimals as the hub gave (what the renderer draws). */
function inUnit(option: DeviceValueOption, unit: string | null): string | null {
  const { reading } = option
  const shown = splitReading(reading, null)
  if (unit === null || shown.value === null) return reading
  const converted = convertShown(shown.value, option.quantity, shown.unit, unit)
  if (converted === null) return reading
  return `${converted.toFixed(shown.number.split(/[.,]/)[1]?.length ?? 0)} ${unit}`
}

/**
 * The readings of a draft's bindings in the unit it shows; a value the hub did not answer is `null`, never a made-up
 * number.
 */
export function readingsOf(draft: WidgetDraft, byId: ReadonlyMap<number, DeviceSearchItem>): PreviewReadings {
  return new Map(
    readBindingsOf(draft).map((binding) => {
      const option = optionOfPick(pickedOf(binding), byId.get(binding.deviceId))
      return [bindingKey(binding), option === undefined ? null : inUnit(option, draft.unit)]
    }),
  )
}

/** Whether a primary-action tap on this draft's device only opens the device (a lock or an alarm panel: phase A rule). */
export function tapOpensDevice(draft: WidgetDraft, byId: ReadonlyMap<number, DeviceSearchItem>): boolean {
  if (draft.tap !== 'primary-action') return false
  const first = draft.bindings[0]
  const item = first === undefined ? undefined : byId.get(first.deviceId)
  return item !== undefined && OPENS_DEVICE_TYPES.includes(item.type)
}
