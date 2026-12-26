/**
 * Today's minimum and maximum as the ends of a gauge (planning#1617): what the hub answers for a value read with
 * `today`, and the draft's two ends switched to it and back. Pure — no React.
 *
 * `today` in the answer is the only sign that a hub knows the field: `null` when it has none to give now (nothing
 * recorded, or not known yet), absent from a hub that does not know it (it reads the value and ignores the request).
 */
import type { DeviceValueOption } from '@dominevo/types'

import { isRecord } from '../../data/cap-query.js'
import { suggestedEnds } from './picked-defaults.js'
import { TODAY_KEY, splitReading } from './preview-content.js'
import { UNIT_SCALES, convertShown } from './unit-scales.js'
import { hubUnitOf } from './value-units.js'
import { writesToday, type DayExtreme, type DraftRangeEnd, type WidgetDraft } from './widget-draft.js'

/** The day's extremes in the value's base unit. */
export interface DayExtremes {
  readonly min: number
  readonly max: number
}

export type TodayAnswer =
  /** Not asked, not answered yet, or a hub that does not know the field: it is not offered. */
  | { readonly kind: 'unknown' }
  /** The hub knows the field; `null` when it has none to give now, which is not "nothing happened today". */
  | { readonly kind: 'known'; readonly extremes: DayExtremes | null }

export const TODAY_UNKNOWN: TodayAnswer = { kind: 'unknown' }

/** One item of a `readValues` answer. */
export function todayAnswerOf(item: unknown): TodayAnswer {
  if (!isRecord(item) || !('today' in item) || item.today === undefined) return TODAY_UNKNOWN
  const { today } = item
  if (!isRecord(today) || typeof today.min !== 'number' || typeof today.max !== 'number') return { kind: 'known', extremes: null }
  return { kind: 'known', extremes: { min: today.min, max: today.max } }
}

/** The day's extremes as the hub would write them: in the unit shown, with the decimals of the reading. */
export function todayReadings(answer: TodayAnswer, option: DeviceValueOption | undefined, unit: string | null): ReadonlyMap<string, string | null> {
  const extremes = answer.kind === 'known' ? answer.extremes : null
  if (extremes === null || option === undefined) return new Map([[TODAY_KEY.min, null], [TODAY_KEY.max, null]])
  const shown = unit ?? hubUnitOf(option)
  const base = option.quantity === undefined ? null : (Object.keys(UNIT_SCALES[option.quantity] ?? {})[0] ?? null)
  const digits = splitReading(option.reading ?? null, null).number.split(/[.,]/)[1]?.length ?? 0
  const written = (value: number): string => {
    // A quantity with one unit only has no scale: the number is already the shown one.
    const converted = base === null ? value : (convertShown(value, option.quantity, base, shown) ?? value)
    return shown === null ? converted.toFixed(digits) : `${converted.toFixed(digits)} ${shown}`
  }
  return new Map([[TODAY_KEY.min, written(extremes.min)], [TODAY_KEY.max, written(extremes.max)]])
}

const isToday = (end: DraftRangeEnd): boolean => end.kind === 'today'

/** Whether the design reads today's extremes: as an end of a gauge, or under a plain value. */
export function usesToday(draft: Pick<WidgetDraft, 'rangeMin' | 'rangeMax' | 'type' | 'variant' | 'showToday'>): boolean {
  return writesToday(draft) || isToday(draft.rangeMin) || isToday(draft.rangeMax)
}

export type RangeEnds = Pick<WidgetDraft, 'rangeMin' | 'rangeMax'>

const EMPTY: DraftRangeEnd = { kind: 'fixed', text: '' }
const today = (of: DayExtreme): DraftRangeEnd => ({ kind: 'today', of })

/**
 * Both ends switched to today's, or back. Going back restores the ends there were (`before`); a design that was stored
 * with today's has none, and takes the usual ends of what it measures.
 */
export function withToday(draft: RangeEnds & Pick<WidgetDraft, 'unit'>, on: boolean, before: RangeEnds | null, option: DeviceValueOption | undefined): RangeEnds {
  if (on) return { rangeMin: today('min'), rangeMax: today('max') }
  if (before !== null) return before
  const suggested = suggestedEnds(option, draft.unit)
  const back = (end: DraftRangeEnd, text: string | undefined): DraftRangeEnd => (isToday(end) ? (text === undefined ? EMPTY : { kind: 'fixed', text }) : end)
  return { rangeMin: back(draft.rangeMin, suggested?.min), rangeMax: back(draft.rangeMax, suggested?.max) }
}

/** What the pages of the flow need to offer and show today's ends. */
export interface TodayEnds {
  readonly answer: TodayAnswer
  readonly readings: ReadonlyMap<string, string | null>
}
