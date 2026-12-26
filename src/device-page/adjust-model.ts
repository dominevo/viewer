/** How an adjustment is drawn, decided from its control alone. */
import type { HeroControl } from '@dominevo/types'
import { snapValue } from '../components/ui/slider-model.js'
import { heroText, type HeroLocale } from '../hero/hero-view.js'
import { withUnit } from './page-model.js'

type Slider = Extract<HeroControl, { kind: 'slider' }>
type Picker = Extract<HeroControl, { kind: 'picker' }>

/** A temperature is set in steps; any other level is slid. */
export function isStepped(control: Pick<Slider, 'unit'>): boolean {
  return control.unit.startsWith('°')
}

function decimalsOf(step: number): number {
  return Math.min(6, String(step).split('.')[1]?.length ?? 0)
}

/** One step up or down, without the noise of a binary fraction. */
export function stepBy(value: number, step: number, direction: -1 | 1): number {
  return Number((value + direction * step).toFixed(Math.max(decimalsOf(step), decimalsOf(value))))
}

/** Where a press of a stepper goes; `null` = the value is not known, or there is no further that way. */
export function stepFrom(control: Pick<Slider, 'value' | 'min' | 'max' | 'step'>, direction: -1 | 1): number | null {
  if (control.value === null) return null
  const next = snapValue(control.value + direction * control.step, control)
  return next === control.value ? null : next
}

/** `null` = the device has not reported a level: a dash, never the minimum. */
export function levelText(value: number | null, unit: string, language: string, step = 1): string {
  return value === null ? '—' : withUnit(new Intl.NumberFormat(language, { maximumFractionDigits: Math.max(2, decimalsOf(step)) }).format(value), unit)
}

export interface PickerOption {
  readonly value: string
  readonly label: string
}

/** The hub's own words for an option, else the value as the device spells it, made readable. */
export function optionLabel(control: Pick<Picker, 'optionLabels'>, value: string, locale: HeroLocale): string {
  const named = control.optionLabels?.[value]
  if (named !== undefined) return heroText(named, locale)
  const words = value.replace(/_/g, ' ').trim()
  return words === '' ? value : `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

/** Repeated options are one: two segments with one value would both be marked. */
export function pickerOptions(control: Picker, locale: HeroLocale): readonly PickerOption[] {
  return [...new Set(control.options)].map((value) => ({ value, label: optionLabel(control, value, locale) }))
}

const SEGMENTS_MAX = 4
const SEGMENT_CHARS = 40

/** Few short choices are segments; anything longer opens a list, so no word is cut. */
export function fitsSegments(options: readonly PickerOption[]): boolean {
  const longest = Math.max(0, ...options.map((o) => o.label.length))
  return options.length > 0 && options.length <= SEGMENTS_MAX && longest * options.length <= SEGMENT_CHARS
}
