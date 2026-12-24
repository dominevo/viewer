/**
 * app-rules-times — the send times of a rule (a `schedule` field in its `times` mode): a time is stored as a one-minute
 * window that ENDS at it, and the hub sends when a window ends (planning#1504). Days are 0 = Sunday, as the hub stores
 * them. A schedule that is more than a list of times is `null` here: it is kept as it is, never rewritten.
 */
import type { TFunction } from 'i18next'

import { formatClock } from '../components/ui/date-time-picker-model.js'

const DAY_MINUTES = 1440
const WEEK = 7
const MS_PER_DAY = 86_400_000
/** A Sunday, so that day `n` of the week is `n` days later. */
const SUNDAY_MS = Date.UTC(2026, 0, 4)
const WINDOW_KEYS: ReadonlySet<string> = new Set(['days', 'startMinute', 'endMinute'])
/** From this many days in a row on, they read as a range. */
const RANGE_FROM = 3

type Raw = Readonly<Record<string, unknown>>

export interface SendTime {
  /** 0 = Sunday .. 6 = Saturday, ascending. */
  readonly days: readonly number[]
  /** Minute of the day. */
  readonly minute: number
}

interface Window extends Raw {
  readonly days: readonly number[]
  readonly startMinute: number
  readonly endMinute: number
}

function isRecord(value: unknown): value is Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function isWithin(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max
}
/** Only days and minutes: a window that also follows the sun is not a time a person can read here. */
function isPlainWindow(value: unknown): value is Window {
  if (!isRecord(value) || !Object.keys(value).every((key) => WINDOW_KEYS.has(key))) return false
  return Array.isArray(value['days']) && value['days'].every((day) => isWithin(day, WEEK - 1)) && isWithin(value['startMinute'], DAY_MINUTES) && isWithin(value['endMinute'], DAY_MINUTES)
}

const ascending = (days: readonly number[]): readonly number[] => [...days].sort((a, b) => a - b)
const shifted = (days: readonly number[], by: number): readonly number[] => days.map((day) => (day + by + WEEK) % WEEK)

/** The times a schedule stands for; none when nothing is stored; `null` when it holds something else than times. */
export function sendTimesOf(schedule: unknown): readonly SendTime[] | null {
  if (schedule === null || schedule === undefined) return []
  if (!isRecord(schedule) || schedule['invert'] === true || !Array.isArray(schedule['windows'])) return null
  const windows: readonly unknown[] = schedule['windows']
  if (!windows.every(isPlainWindow)) return null
  return windows.map(({ days, endMinute }) => {
    const minute = endMinute % DAY_MINUTES
    // A window's days are the ones it STARTS on: one that ends at midnight sends on the day after.
    return { days: ascending(minute === 0 ? shifted(days, 1) : days), minute }
  })
}

/** The stored schedule with these times in place of its own; its other settings (a time zone) stay. */
export function withSendTimes(stored: unknown, times: readonly SendTime[]): Raw {
  return {
    ...(isRecord(stored) ? stored : {}),
    windows: times.map(({ days, minute }) => ({
      days: ascending(minute === 0 ? shifted(days, -1) : days),
      startMinute: (minute + DAY_MINUTES - 1) % DAY_MINUTES,
      endMinute: minute,
    })),
  }
}

/** The day of the week as `WeekdayChips` counts it (0 = Monday), and back. */
export const toChipDay = (day: number): number => (day + WEEK - 1) % WEEK
export const fromChipDay = (chip: number): number => (chip + 1) % WEEK

/** "every day", "Monday to Friday", "Saturday and Sunday". */
export function daysText(t: TFunction, locale: string, days: readonly number[]): string {
  const chips = ascending(days.map(toChipDay))
  if (chips.length === WEEK) return t('v2.appRules.times.everyDay')
  const format = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' })
  const names = chips.map((chip) => format.format(new Date(SUNDAY_MS + fromChipDay(chip) * MS_PER_DAY)))
  const first = names[0]
  const last = names[names.length - 1]
  if (first === undefined || last === undefined) return ''
  if (names.length === 1) return first
  const inARow = chips.every((chip, index) => index === 0 || chip === (chips[index - 1] ?? chip) + 1)
  if (names.length >= RANGE_FROM && inARow) return t('v2.appRules.times.range', { first, last })
  return t('v2.appRules.times.list', { names: names.slice(0, -1).join(', '), last })
}

/** Every time with its days, in one line. */
export function timesText(t: TFunction, locale: string, times: readonly SendTime[]): string {
  if (times.length === 0) return t('v2.appRules.times.none')
  return times.map(({ days, minute }) => `${formatClock(minute)} ${daysText(t, locale, days)}`).join(' · ')
}
