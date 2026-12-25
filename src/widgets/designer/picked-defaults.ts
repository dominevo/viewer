/**
 * What a newly picked value fills in for the person (planning#1617): the ends of a gauge from what the value measures, and
 * the widget's name from the device. Only over what nobody typed: an empty field, or one still holding the last default.
 * Pure — no React.
 */
// i18n-ok-file: unit symbols, the same in every language
import type { DeviceValueOption } from '@dominevo/types'

import { convertShown } from './unit-scales.js'
import { hubUnitOf, typedNumber } from './value-units.js'
import type { DraftRangeEnd, WidgetDraft } from './widget-draft.js'

interface Ends {
  readonly min: number
  readonly max: number
  /** The unit the two are written in here. */
  readonly unit: string
}

/** The everyday range of what a home measures. A quantity with no such range (a total, a distance) suggests nothing. */
export const SUGGESTED_ENDS: Readonly<Record<string, Ends>> = {
  temperature: { min: -10, max: 40, unit: '°C' },
  humidity: { min: 0, max: 100, unit: '%' },
  percentage: { min: 0, max: 100, unit: '%' },
  pressure: { min: 980, max: 1040, unit: 'hPa' },
  speed: { min: 0, max: 20, unit: 'm/s' },
  'precipitation-rate': { min: 0, max: 50, unit: 'mm/h' },
  precipitation: { min: 0, max: 50, unit: 'mm' },
  power: { min: 0, max: 3000, unit: 'W' },
  'concentration-volume': { min: 400, max: 2000, unit: 'ppm' },
}

/** What the last pick filled in, as text; `null` for what it left alone. */
export interface FilledIn {
  readonly min: string | null
  readonly max: string | null
  readonly name: string | null
}

export const NOTHING_FILLED: FilledIn = { min: null, max: null, name: null }

/** Nobody typed it: empty, or what the last pick filled in. */
function untouched(end: DraftRangeEnd, filled: string | null): boolean {
  return end.kind === 'fixed' && (end.text.trim() === '' || end.text === filled)
}

/** The suggested ends of a value in the unit the design shows; `null` when there is nothing sensible to suggest. */
export function suggestedEnds(option: DeviceValueOption | undefined, unit: string | null): { readonly min: string; readonly max: string } | null {
  const ends = option?.quantity === undefined ? undefined : SUGGESTED_ENDS[option.quantity]
  if (ends === undefined) return null
  const shown = unit ?? hubUnitOf(option)
  const [min, max] = [ends.min, ends.max].map((end) => convertShown(end, option?.quantity, ends.unit, shown))
  return min === null || max === null || min === undefined || max === undefined ? null : { min: typedNumber(min), max: typedNumber(max) }
}

export interface PickedDefaults {
  readonly draft: WidgetDraft
  readonly filled: FilledIn
}

/** The draft after a pick, with the ends (both or neither) and the name filled in where nobody typed. */
export function withPickedDefaults(draft: WidgetDraft, option: DeviceValueOption | undefined, deviceName: string | undefined, filled: FilledIn): PickedDefaults {
  let next = draft
  let done = filled
  if (draft.type === 'gauge' && untouched(draft.rangeMin, filled.min) && untouched(draft.rangeMax, filled.max)) {
    const ends = suggestedEnds(option, draft.unit)
    next = { ...next, rangeMin: { kind: 'fixed', text: ends?.min ?? '' }, rangeMax: { kind: 'fixed', text: ends?.max ?? '' } }
    done = { ...done, min: ends?.min ?? null, max: ends?.max ?? null }
  }
  const name = deviceName?.trim() ?? ''
  if (name !== '' && (draft.name.trim() === '' || draft.name === filled.name)) {
    next = { ...next, name }
    done = { ...done, name }
  }
  return { draft: next, filled: done }
}
