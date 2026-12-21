/**
 * What the designer's preview shows (planning#1353): the RN twin of `WidgetContent.swift`. Pure — no React.
 *
 * The preview reads the hub's display string of a value (`reading`, e.g. "21.5 °C") and splits it into a number and a
 * unit. It applies the decimals; it does NOT convert units (the renderer does, from the raw reading), so a unit
 * override shows the hub's own unit here. The nothing-picked state shows a dash.
 */
import type { GaugeScale } from './gauge-scale.js'
import { MULTI_ROW_LIMIT, colorChoiceOf, WIDGET_COLOR_CHOICES } from './widget-design-rules.js'
import { iconKeyForDeviceType } from '../../accessories/accessory-icon-keys.js'
import type { PaletteRoleId } from '../../theme/palette-roles.js'
import { parseFixed, type DraftBinding, type WidgetDraft } from './widget-draft.js'
import type { WidgetFamily, WidgetType, WidgetVariant } from './create-flow.js'
import type { IconKey } from '@dominevo/types'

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

/** The hub's display string of one value, keyed by `valueKey`; `null` when it is unknown. */
export type PreviewReadings = ReadonlyMap<string, string | null>

export interface PreviewRow {
  readonly caption: string | null
  readonly headline: string
}

export interface PreviewContent {
  readonly type: WidgetType
  readonly variant: WidgetVariant
  readonly title: string
  readonly headline: string
  readonly number: string
  readonly unit: string | null
  /** 0...1, or `null` when the gauge cannot be computed (no range, no reading). */
  readonly fraction: number | null
  /** The zones variant's thresholds as 0...1 positions on the range, in order; empty for any other variant. */
  readonly thresholds: readonly number[]
  readonly isGauge: boolean
  /** A line / area / extremes / bars chart. */
  readonly isChart: boolean
  readonly isSnapshot: boolean
  readonly isMulti: boolean
  readonly rows: readonly PreviewRow[]
  readonly iconKey: string
  readonly role: PaletteRoleId
  /** The gauge's colour scale (planning#1412), from the draft's `scale`; absent for the single look colour and for zones. */
  readonly scale?: GaugeScale
  readonly trendWindow: WidgetDraft['trendWindow']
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

function readingOf(binding: DraftBinding | undefined, readings: PreviewReadings, key: (b: DraftBinding) => string): string | null {
  return binding === undefined ? null : (readings.get(key(binding)) ?? null)
}

function fractionOf(value: number | null, min: number | null, max: number | null): number | null {
  if (value === null || min === null || max === null || max <= min) return null
  return Math.min(1, Math.max(0, (value - min) / (max - min)))
}

/** The ends of a gauge: a fixed end is a number, a device end is that device's reading. */
function endOf(
  end: WidgetDraft['rangeMin'],
  readings: PreviewReadings,
  key: (b: DraftBinding) => string,
): number | null {
  if (end.kind === 'fixed') return parseFixed(end.text)
  return splitReading(readingOf(end.binding ?? undefined, readings, key), null).value
}

export function buildPreviewContent(
  draft: WidgetDraft,
  readings: PreviewReadings,
  key: (binding: DraftBinding) => string,
  /** The icon an unset `icon` falls back to: the picked device type's catalogue icon, else the plain circle. */
  defaultIconKey: string = DEFAULT_ICON_KEY,
): PreviewContent {
  const title = draft.name.trim() === '' ? NO_READING : draft.name.trim()
  const isSnapshot = draft.type === 'camera'
  const isMulti = draft.type === 'list'
  const isGauge = draft.type === 'gauge'
  const isChart = draft.type === 'line'
  const first = splitReading(readingOf(draft.bindings[0], readings, key), draft.precision)
  const unit = first.unit
  const rows: PreviewRow[] = isMulti
    ? draft.bindings.map((binding) => {
        const row = splitReading(readingOf(binding, readings, key), draft.precision)
        return {
          caption: binding.label !== undefined && binding.label !== '' ? binding.label : null,
          headline: row.unit === null ? row.number : `${row.number} ${row.unit}`,
        }
      })
    : []
  const headline = isSnapshot ? NO_READING : unit === null ? first.number : `${first.number} ${unit}`
  const low = isGauge ? endOf(draft.rangeMin, readings, key) : null
  const high = isGauge ? endOf(draft.rangeMax, readings, key) : null
  const fraction = isGauge
    ? fractionOf(first.value, low, high)
    : null
  const thresholds =
    isGauge && draft.variant === 'zones'
      ? draft.zones.flatMap((end) => {
          const at = fractionOf(endOf(end, readings, key), low, high)
          return at === null ? [] : [at]
        })
      : []
  return {
    type: draft.type,
    variant: draft.variant,
    thresholds,
    isChart,
    trendWindow: draft.trendWindow,
    ...(isGauge ? scaleOf(draft) : {}),
    title,
    headline,
    number: isSnapshot ? NO_READING : first.number,
    unit: isSnapshot ? null : unit,
    fraction,
    isGauge,
    isSnapshot,
    isMulti,
    rows,
    iconKey: draft.icon ?? defaultIconKey,
    role: (WIDGET_COLOR_CHOICES.find((c) => c.id === draft.color) ?? colorChoiceOf(undefined)).role,
  }
}

/** The draft's gauge scale as the preview draws it: none for the single look colour and for zones (their own bands). */
function scaleOf(draft: WidgetDraft): { readonly scale?: GaugeScale } {
  if (draft.variant === 'zones' || draft.scale.mode === 'single') return {}
  const { mode, from, mid, to } = draft.scale
  return { scale: { mode, from, to, ...(mid !== null ? { mid } : {}) } }
}

/** `WidgetContent.visibleRows(for:)`: the rows a family has room for. */
export function visibleRows(content: PreviewContent, family: WidgetFamily): readonly PreviewRow[] {
  return content.rows.slice(0, MULTI_ROW_LIMIT[family])
}
