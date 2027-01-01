/**
 * Which values a widget type can show (planning#1412), as pure rules over what `deviceManager.search` answers.
 * A value is judged by the facts the hub gives (`reading`, `quantity`, `unit`), never by a device's name or type, and the
 * ask the picker sends is a list of capabilities, never of devices. Pure — no React.
 */
import type { DeviceSearchItem, DeviceSearchRequires, DeviceValueOption } from '@dominevo/types'
import { CAMERA_REQUIRES } from '../../components/device-value-picker/picked-devices.js'
import type { WidgetType } from './create-flow.js'

/**
 * The capabilities whose readings are numbers (the series kinds of the hub's history catalogue that are gauges). Asking
 * `deviceManager.search` for none of them returns devices with no values at all, which is why a composite device
 * (a weather station) used to show nothing to pick.
 */
// Hand-listed: `@dominevo/types/client` exports no catalogue of which caps carry a number or a state. When the server
// adds one (planning#1412), derive both lists from it and drop these; `value-fit.spec.ts` pins their shape meanwhile.
export const NUMERIC_VALUE_CAPS: readonly string[] = [
  'air-quality-sensor',
  'ambient-light-sensor',
  'battery',
  'climate-control',
  'cover',
  'energy-system',
  'fan-control',
  'heat-pump-status',
  'heating-valve',
  'humidifier',
  'humidity-sensor',
  'numeric-sensor',
  'power-meter',
  'pressure-sensor',
  'temperature-sensor',
  'valve',
  'water-heater',
  'weather',
  'weather-station',
]

/** The capabilities whose readings are a state word (open, locked, playing…). */
export const STATE_VALUE_CAPS: readonly string[] = [
  'alarm-panel',
  'enum-sensor',
  'lock-control',
  'media-player',
  'presence',
  'vacuum-control',
]

/** What the picker asks the hub for, per type: the caps that can supply a value of that kind. */
export function searchRequiresFor(type: WidgetType): DeviceSearchRequires {
  switch (type) {
    case 'camera':
      return CAMERA_REQUIRES
    case 'gauge':
    case 'line':
      return { caps: [...NUMERIC_VALUE_CAPS], mode: 'any' }
    case 'value':
    case 'list':
    case 'control':
      return { caps: [...NUMERIC_VALUE_CAPS, ...STATE_VALUE_CAPS], mode: 'any' }
  }
}

/** The leading number of a reading ("21.5 °C" → 21.5), or `null` when it is not a number. */
export function readingNumber(reading: string | null): number | null {
  if (reading === null) return null
  const match = /^\s*(-?\d+(?:[.,]\d+)?)/.exec(reading)
  if (match === null) return null
  const value = Number((match[1] ?? '').replace(',', '.'))
  return Number.isFinite(value) ? value : null
}

/** Whether a value has a number to draw: a gauge or a chart over text would draw nothing true. */
export function isNumeric(option: DeviceValueOption): boolean {
  return readingNumber(option.reading) !== null
}

/** Whether `option` fits `type`: a gauge and a chart need a number; the rest take any value. */
export function fits(type: WidgetType, option: DeviceValueOption): boolean {
  return type === 'gauge' || type === 'line' ? isNumeric(option) : true
}

/** The devices that still have a value for `type`, each with only the values that fit; a device left with none is hidden. */
export function fittingItems(type: WidgetType, items: readonly DeviceSearchItem[]): readonly DeviceSearchItem[] {
  return items.flatMap((item) => {
    const values = item.values.filter((option) => fits(type, option))
    return item.compatible && values.length > 0 ? [{ ...item, values }] : []
  })
}

/** What a value says it measures. `'device'` only points at the device's own setting: the search does not say which. */
function namedQuantity(option: DeviceValueOption | undefined): DeviceValueOption['quantity'] {
  return option?.quantity === 'device' ? undefined : option?.quantity
}

/** Whether {@link fittingEnds} leaves out devices for what they measure. */
export function endsAreFiltered(main: DeviceValueOption | undefined): boolean {
  return namedQuantity(main) !== undefined
}

/**
 * Whether `option` can be an end or a threshold of a gauge over `main`: a number, in the same quantity when both name one
 * (a temperature is never the maximum of a power gauge).
 */
export function rangeEndFits(option: DeviceValueOption, main: DeviceValueOption | undefined): boolean {
  if (!isNumeric(option)) return false
  const [ours, theirs] = [namedQuantity(main), namedQuantity(option)]
  return ours === undefined || theirs === undefined || ours === theirs
}

/** The devices that still have a value that can be an end or a threshold of a gauge over `main`. */
export function fittingEnds(main: DeviceValueOption | undefined, items: readonly DeviceSearchItem[]): readonly DeviceSearchItem[] {
  return items.flatMap((item) => {
    const values = item.values.filter((option) => rangeEndFits(option, main))
    return item.compatible && values.length > 0 ? [{ ...item, values }] : []
  })
}

/** The ask for a gauge end: any numeric capability. */
export const RANGE_END_REQUIRES: DeviceSearchRequires = { caps: NUMERIC_VALUE_CAPS, mode: 'any' }

/** What a draft binds, as far as the resolve cares. */
export interface ResolveAsk {
  readonly type: WidgetType
  /** Every binding the draft reads: its values and, for a gauge, the device ends. */
  readonly bindings: readonly { readonly cap?: string }[]
}

/**
 * What the designer asks for when it resolves the picked devices: the type's capabilities, the ends' ones for a gauge, and
 * the capabilities the design itself names. The hub answers only the values that are ASKED for, so a resolve without this
 * reads no value at all and the preview is empty.
 */
export function resolveRequiresFor({ type, bindings }: ResolveAsk): DeviceSearchRequires {
  if (type === 'camera') return CAMERA_REQUIRES
  const ends = type === 'gauge' ? NUMERIC_VALUE_CAPS : []
  const named = bindings.flatMap((b) => (b.cap === undefined ? [] : [b.cap]))
  return { caps: [...new Set([...(searchRequiresFor(type).caps ?? []), ...ends, ...named])], mode: 'any' }
}
