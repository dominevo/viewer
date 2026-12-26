/**
 * What the designer's preview shows (planning#1353, #1617): the design's own trees and what their binds read, the way
 * `WidgetInterpreter.swift` answers them. Pure — no React.
 *
 * It reads the hub's display string of a value (`reading`, e.g. "21.5 °C") and splits it into a number and a unit. It
 * applies the decimals; the readings arrive in the design's unit already (`readingsOf`).
 */
import type { IconKey } from '@dominevo/types'

import { iconKeyForDeviceType } from '../../accessories/accessory-icon-keys.js'
import type { PaletteRoleId } from '../../theme/palette-roles.js'
import type { WidgetType } from './create-flow.js'
import type { GaugeScale } from './gauge-scale.js'
import { colorChoiceOf, WIDGET_COLOR_CHOICES } from './widget-design-rules.js'
import { coloursWholeRing, designFromDraft, parseFixed, writesToday, type DayExtreme, type DraftBinding, type DraftRangeEnd, type WidgetDraft } from './widget-draft.js'
import type { Trees } from './widget-variant-trees.js'

/** Shown where there is no reading. */
export const NO_READING = '—'

/** The catalog icon a template draws when the design names none (`ControlIcon.neutralKey`). */
export const DEFAULT_ICON_KEY = 'circle'

/** What "default icon" draws for a design: the first picked device's type icon, else the template's neutral circle. */
export function defaultIconKeyFor(firstDeviceType: string | undefined): IconKey {
  return firstDeviceType === undefined ? DEFAULT_ICON_KEY : iconKeyForDeviceType(firstDeviceType)
}

/** The icon a design draws in the list: its own pick, else the default for its first device's type. */
export function designIconKey(icon: IconKey | null | undefined, firstDeviceType: string | undefined): IconKey {
  return icon ?? defaultIconKeyFor(firstDeviceType)
}

/** The key a day's extreme of the gauge's own value is read under, beside the picked values. */
export const TODAY_KEY: Readonly<Record<DayExtreme, string>> = { min: 'today:min', max: 'today:max' }

/** The hub's display string of one value, keyed by `valueKey` (or `TODAY_KEY`); `null` when it is unknown. */
export type PreviewReadings = ReadonlyMap<string, string | null>

/** One value as the trees bind it. */
export interface PreviewValue {
  readonly number: string
  readonly unit: string | null
  readonly label: string
}

export interface PreviewContent {
  readonly type: WidgetType
  /** The design's name, or a dash while it has none. */
  readonly title: string
  /** The trees the design writes, one per format. */
  readonly trees: Trees
  /** The values by the key the trees bind: `main`, or `a`...`d` for a list. */
  readonly values: ReadonlyMap<string, PreviewValue>
  /** The ends of a gauge, or the day's extremes of a plain value, as they are drawn; `null` for one with no answer. */
  readonly low: string | null
  readonly high: string | null
  /** The ends without their decimals, for a face too small for them; `null` when that says nothing new or writes one number twice. */
  readonly whole: WholeEnds | null
  /** 0...1, or `null` when the gauge cannot be computed (no range, no reading). */
  readonly fraction: number | null
  /** The zones variant's thresholds as 0...1 positions on the range, in order; empty for any other variant. */
  readonly thresholds: readonly number[]
  /** The whole arc is coloured, with the value marked on it. */
  readonly coloured: boolean
  readonly iconKey: string
  /** The person picked the icon; without one a full ring draws none. */
  readonly iconPicked: boolean
  readonly role: PaletteRoleId
  /** The gauge's colour scale (planning#1412); absent for the single look colour and for zones. */
  readonly scale?: GaugeScale
  readonly trendWindow: WidgetDraft['trendWindow']
}

/** The ends of a gauge without their decimals; an end with no answer is empty. */
export interface WholeEnds {
  readonly low: string
  readonly high: string
}

interface SplitReading {
  readonly number: string
  readonly unit: string | null
  readonly value: number | null
}

/** "21.5 °C" → number "21.5", unit "°C". A reading that is not a number stays whole in `number`. */
export function splitReading(reading: string | null, precision: number | null): SplitReading {
  if (reading === null || reading.trim() === '') return { number: NO_READING, unit: null, value: null }
  const match = /^\s*(-?\d+(?:[.,]\d+)?)\s*(.*)$/.exec(reading)
  if (match === null) return { number: reading.trim(), unit: null, value: null }
  const value = Number(match[1]?.replace(',', '.'))
  const unit = (match[2] ?? '').trim()
  const number = precision === null || !Number.isFinite(value) ? (match[1] ?? '') : value.toFixed(precision)
  return { number, unit: unit === '' ? null : unit, value: Number.isFinite(value) ? value : null }
}

/** `WidgetFormatter.joined`: a unit hugs the number when it is a symbol, a word-like one is set apart. */
export function joinedUnit(number: string, unit: string | null): string {
  if (unit === null) return number
  return unit.startsWith('%') || unit.startsWith('°') ? `${number}${unit}` : `${number}\u00A0${unit}`
}

type KeyOf = (binding: DraftBinding) => string

function readingOf(binding: DraftBinding | undefined, readings: PreviewReadings, key: KeyOf): string | null {
  return binding === undefined ? null : (readings.get(key(binding)) ?? null)
}

function fractionOf(value: number | null, min: number | null, max: number | null): number | null {
  if (value === null || min === null || max === null || max <= min) return null
  return Math.min(1, Math.max(0, (value - min) / (max - min)))
}

/** The ends of a gauge: a fixed end is a number, a device end is that device's reading, today's end the day's extreme. */
function endOf(end: DraftRangeEnd, readings: PreviewReadings, key: KeyOf): number | null {
  if (end.kind === 'fixed') return parseFixed(end.text)
  if (end.kind === 'today') return splitReading(readings.get(TODAY_KEY[end.of]) ?? null, null).value
  return splitReading(readingOf(end.binding ?? undefined, readings, key), null).value
}

/** `WidgetFormatter.end`: as many decimals as the value has, without the zeros that say nothing. */
function endText(end: number | null, digits: number): string | null {
  return end === null ? null : String(Number(end.toFixed(digits)))
}

/** A whole end as text, never "-0". */
function wholeText(end: number | null): string {
  return end === null ? '' : String(end || 0)
}

/** `WidgetFormatter.wholeRange`: the nearest whole numbers, but never one that leaves out a value inside the exact range. */
function wholeRange(low: number | null, high: number | null, value: number | null, digits: number): { readonly low: number | null; readonly high: number | null } {
  const shown = (number: number): number => Number(number.toFixed(digits))
  const nearest = (end: number): number => Math.sign(end) * Math.round(Math.abs(end))
  const holds = (end: number | null, side: 1 | -1): number | null => {
    if (end === null) return null
    const contradicts = value !== null && side * shown(value) <= side * shown(end) && side * shown(value) > side * nearest(end)
    return contradicts ? side * Math.ceil(side * end) : nearest(end)
  }
  return { low: holds(low, -1), high: holds(high, 1) }
}

/** The interpreter's `wholeEnds`: decided for the pair. */
function wholeEnds(low: number | null, high: number | null, value: number | null, digits: number): WholeEnds | null {
  const range = wholeRange(low, high, value, digits)
  const whole = { low: wholeText(range.low), high: wholeText(range.high) }
  const same = whole.low === (endText(low, digits) ?? '') && whole.high === (endText(high, digits) ?? '')
  return same || whole.low === whole.high ? null : whole
}

export function buildPreviewContent(
  draft: WidgetDraft,
  readings: PreviewReadings,
  key: KeyOf,
  /** The icon an unset `icon` falls back to: the picked device type's catalogue icon, else the plain circle. */
  defaultIconKey: string = DEFAULT_ICON_KEY,
): PreviewContent {
  const isGauge = draft.type === 'gauge'
  const design = designFromDraft(draft)
  const first = splitReading(readingOf(draft.bindings[0], readings, key), draft.precision)
  const values = new Map(
    draft.bindings.map((binding, index) => {
      const { number, unit } = splitReading(readingOf(binding, readings, key), draft.precision)
      const source = draft.type === 'list' ? design.sources[index]?.key : 'main'
      return [source ?? '', { number, unit, label: binding.label ?? '' }] as const
    }),
  )
  const today = writesToday(draft)
  const low = isGauge ? endOf(draft.rangeMin, readings, key) : today ? endOf({ kind: 'today', of: 'min' }, readings, key) : null
  const high = isGauge ? endOf(draft.rangeMax, readings, key) : today ? endOf({ kind: 'today', of: 'max' }, readings, key) : null
  const digits = draft.precision ?? first.number.split(/[.,]/)[1]?.length ?? 0
  const thresholds =
    isGauge && draft.variant === 'zones'
      ? draft.zones.flatMap((end) => {
          const at = fractionOf(endOf(end, readings, key), low, high)
          return at === null ? [] : [at]
        })
      : []
  return {
    type: draft.type,
    title: draft.name.trim() === '' ? NO_READING : draft.name.trim(),
    trees: design.sizes,
    values,
    low: endText(low, digits),
    high: endText(high, digits),
    whole: wholeEnds(low, high, first.value, digits),
    fraction: isGauge ? fractionOf(first.value, low, high) : null,
    thresholds,
    coloured: coloursWholeRing(draft),
    iconKey: draft.icon ?? defaultIconKey,
    iconPicked: draft.icon !== null,
    role: (WIDGET_COLOR_CHOICES.find((c) => c.id === draft.color) ?? colorChoiceOf(undefined)).role,
    ...(isGauge ? scaleOf(draft) : {}),
    trendWindow: draft.trendWindow,
  }
}

/** The draft's gauge scale as the preview draws it: none for the single look colour and for zones (their own bands). */
function scaleOf(draft: WidgetDraft): { readonly scale?: GaugeScale } {
  if (draft.variant === 'zones' || draft.scale.mode === 'single') return {}
  const { mode, from, mid, to } = draft.scale
  return { scale: { mode, from, to, ...(mid !== null ? { mid } : {}) } }
}

/** What a text bind reads (`WidgetInterpreter`'s field of a source); empty for one with no answer. */
export function previewText(content: PreviewContent, bind: string): string {
  if (bind === 'design.name') return content.title
  const [key = '', field = 'text'] = bind.split('.')
  const value = content.values.get(key)
  const number = value?.number ?? NO_READING
  const unit = value?.unit ?? null
  const { low, high } = content
  const range = low === null || high === null ? '' : `${low} – ${high}`
  switch (field) {
    case 'text': return joinedUnit(number, unit)
    case 'number': return number
    case 'unit': return unit ?? ''
    case 'label': return value?.label ?? ''
    case 'min': return low ?? ''
    case 'max': return high ?? ''
    case 'minText': return low === null ? '' : joinedUnit(low, unit)
    case 'maxText': return high === null ? '' : joinedUnit(high, unit)
    case 'range': return range
    case 'rangeText': return range === '' ? '' : joinedUnit(range, unit)
    // No history in the preview: the window it looks back over stands for the change.
    case 'trend': return content.trendWindow
    default: return ''
  }
}

/** Whether a node behind a `showIf` is drawn. */
export function previewShows(content: PreviewContent, showIf: unknown): boolean {
  if (typeof showIf !== 'string') return true
  switch (showIf.split('.')[1]) {
    case 'lacksToday': return content.low === null || content.high === null
    case 'hasMin': return content.low !== null
    case 'hasMax': return content.high !== null
    case 'hasRange': return content.low !== null && content.high !== null
    default: return true
  }
}
