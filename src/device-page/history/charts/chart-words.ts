/** What a chart says in words: its figure, the value under a finger, the time in each state. */
import type { Translate } from '../../../data/export-format.js'
import { withUnit } from '../../adjust-model.js'
import { valueName } from '../cap-words.js'
import { lengthText } from '../run-model.js'
import { figureOf, meanOf, valueAt, type Drawing } from './chart-data.js'
import { DAY_MS, type TimeWindow } from './chart-window.js'
import type { Series } from './series.js'

export interface ChartWording {
  readonly t: Translate
  readonly language: string
  /** The words of states that no capability names. */
  readonly stateName?: (state: string) => string
}

export function numberText(value: number, unit: string | null, language: string): string {
  const digits = Math.abs(value) < 1 ? 2 : 1
  return withUnit(new Intl.NumberFormat(language, { maximumFractionDigits: digits }).format(value), unit)
}

export function stateText(series: Series, state: string, { t, language, stateName }: ChartWording): string {
  if (stateName !== undefined) return stateName(state)
  const value = series.kind === 'boolean' ? state === 'true' : state
  return valueName(series.source?.cap ?? '', series.source?.field ?? '', value, language, { on: t('v2.devicePage.history.on'), off: t('v2.devicePage.history.off') })
}

/** The time on for an on/off series; every state of any other one. */
export function statesText(series: Series, totals: readonly (readonly [string, number])[], wording: ChartWording): string {
  const said = series.kind === 'boolean' ? [['true', totals.find(([s]) => s === 'true')?.[1] ?? 0] as const] : totals
  return said.map(([state, ms]) => `${stateText(series, state, wording)} ${lengthText(ms, wording.t)}`).join(' · ')
}

/** "19.5°" beside the name; `null` = there is no one figure. */
export function figureText(series: Series, drawing: Drawing, wording: ChartWording): string | null {
  const value = figureOf(drawing)
  return value === null ? null : numberText(value, series.unit, wording.language)
}

/** The period before in one line: the mean of a line, the sum of a counter, the time in the states. */
export function beforeText(series: Series, before: Drawing, wording: ChartWording): string {
  const { t, language } = wording
  if (before.kind === 'states') return before.segments.length === 0 ? t('v2.devicePage.charts.beforeUnknown') : t('v2.devicePage.charts.before', { value: statesText(series, before.totals, wording) })
  const value = before.kind === 'line' ? meanOf(before.points) : figureOf(before)
  if (value === null) return t('v2.devicePage.charts.beforeUnknown')
  return t(before.kind === 'line' ? 'v2.devicePage.charts.beforeMean' : 'v2.devicePage.charts.before', { value: numberText(value, series.unit, language) })
}

/** What is drawn at an instant, and when that is. */
export function readingText(series: Series, drawing: Drawing, at: number, window: TimeWindow, wording: ChartWording): string {
  const value = valueAt(drawing, at)
  const said = value === null ? '—' : typeof value === 'number' ? numberText(value, series.unit, wording.language) : stateText(series, value, wording)
  const day = window.to - window.from > DAY_MS ? { day: 'numeric', month: 'short' } as const : {}
  return `${said} · ${new Date(at).toLocaleString(wording.language, { ...day, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`
}
