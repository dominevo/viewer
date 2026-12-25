/** The periods the charts offer, the one before, and the times written under a chart. */
import { shortWeekday } from '../../../lib/friendly-date.js'

const HOUR = 3_600_000
export const DAY_MS = 24 * HOUR

export type Period = 'day' | 'week' | 'month' | 'custom'

export interface TimeWindow {
  readonly from: number
  readonly to: number
}

/** Local midnights: the first and the last day, both included. */
export interface DayRange {
  readonly first: number
  readonly last: number
}

const SPAN = { day: DAY_MS, week: 7 * DAY_MS, month: 30 * DAY_MS } as const
/** A window moves on in steps, so that a clock tick is not a new read. */
const STEPS_PER_WINDOW = 288

export function midnight(at: number, days = 0): number {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime()
}

export function lastDays(now: number, days: number): DayRange {
  return { first: midnight(now, 1 - days), last: midnight(now) }
}

/** The day picked for one end; the other end follows when they would cross. */
export function withDay(range: DayRange, end: 'first' | 'last', day: number): DayRange {
  return end === 'first' ? { first: day, last: Math.max(day, range.last) } : { first: Math.min(day, range.first), last: day }
}

export function windowOf(period: Period, now: number, range: DayRange): TimeWindow {
  if (period === 'custom') return { from: range.first, to: Math.max(range.first + HOUR, Math.min(midnight(range.last, 1), stepped(now, DAY_MS))) }
  const to = stepped(now, SPAN[period])
  return { from: to - SPAN[period], to }
}

function stepped(now: number, span: number): number {
  const step = span / STEPS_PER_WINDOW
  return Math.ceil(now / step) * step
}

export function windowBefore({ from, to }: TimeWindow): TimeWindow {
  return { from: from - (to - from), to: from }
}

export interface Tick {
  /** 0..1 along the window. */
  readonly at: number
  readonly label: string
}

const MAX_TICKS = 7

/** Round local times inside the window: hours of a day, days of a week, dates of anything longer. */
export function ticksOf({ from, to }: TimeWindow, language: string): readonly Tick[] {
  const span = to - from
  if (span <= 0) return []
  const hourly = span <= 1.5 * DAY_MS
  const days = Math.max(1, Math.ceil(span / DAY_MS / MAX_TICKS))
  const label = (at: number): string => {
    if (hourly) return String(new Date(at).getHours()).padStart(2, '0')
    return span <= 7 * DAY_MS ? shortWeekday(at, language) : new Date(at).toLocaleDateString(language, { day: 'numeric', month: 'short' })
  }
  const ticks: Tick[] = []
  const start = midnight(from)
  for (let i = 0; i < 400; i += 1) {
    const d = new Date(start)
    const at = hourly ? new Date(d.getFullYear(), d.getMonth(), d.getDate(), i * 6).getTime() : midnight(start, i * days)
    if (at > to) break
    if (at >= from) ticks.push({ at: (at - from) / span, label: label(at) })
  }
  return ticks
}
