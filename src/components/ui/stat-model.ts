/**
 * What a stat shows, pure. A value that is missing — never measured, a failed measurement,
 * not a finite number — is the dash, NEVER `0`: zero is an answer ("0 % CPU"), absence is not.
 */
export const MISSING_STAT = '—'

export type StatValue = number | string | null | undefined

export interface StatParts {
  /** The text of the value, or `—`. */
  readonly text: string
  /** The unit, only when there is a value to put it after. */
  readonly unit: string | null
  readonly missing: boolean
}

export interface StatFormat {
  /** Fraction digits of a number; trailing zeros are kept (`3.0`). Default: as the number is. */
  readonly decimals?: number
}

export function statParts(value: StatValue, unit?: string, format?: StatFormat): StatParts {
  const missing: StatParts = { text: MISSING_STAT, unit: null, missing: true }
  if (value === null || value === undefined) return missing
  let text: string
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return missing
    text = format?.decimals !== undefined ? value.toFixed(format.decimals) : String(value)
  } else {
    text = value.trim()
    if (text === '') return missing
  }
  return { text, unit: unit !== undefined && unit !== '' ? unit : null, missing: false }
}

/** `42 %`, `—`: the plain-text twin, for an accessibility label. */
export function statSpoken(value: StatValue, unit?: string, format?: StatFormat): string {
  const p = statParts(value, unit, format)
  return p.unit === null ? p.text : `${p.text} ${p.unit}`
}

export type TrendDirection = 'up' | 'down' | 'flat'
export type TrendTone = 'good' | 'bad' | 'neutral'

export interface StatTrend {
  /** The change since the previous reading. `null` = not known: no trend is drawn. */
  readonly delta: number | null
  /** Which way is good news. Default: neither (neutral). */
  readonly goodWhen?: 'up' | 'down'
  /** Text after the arrow (`+3 %`). Default: the signed delta. */
  readonly label?: string
}

export interface TrendLook {
  readonly direction: TrendDirection
  readonly tone: TrendTone
  readonly text: string
}

export function trendLook(trend: StatTrend | undefined): TrendLook | null {
  if (trend === undefined || trend.delta === null || !Number.isFinite(trend.delta)) return null
  const direction: TrendDirection = trend.delta > 0 ? 'up' : trend.delta < 0 ? 'down' : 'flat'
  const tone: TrendTone =
    direction === 'flat' || trend.goodWhen === undefined ? 'neutral' : direction === trend.goodWhen ? 'good' : 'bad'
  const sign = trend.delta > 0 ? '+' : ''
  return { direction, tone, text: trend.label ?? `${sign}${String(trend.delta)}` }
}
