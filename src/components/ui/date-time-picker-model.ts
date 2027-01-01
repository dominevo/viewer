/**
 * Pure model of the `DateTimePicker`: the month strip, the day strip, the hour
 * histogram, the time stepper and the words of the one commit button.
 *
 * Every epoch is a LOCAL midnight / local wall-clock instant, built through the
 * `Date` constructor (never `+ n * 86_400_000`) so a DST day keeps its hours.
 * Footage is the viewer's own recording-days answer (`useDaysWithRecordings`)
 * and coverage ranges (`useRecordingAvailability`); `null` footage means "not
 * answered" and never dims or dots anything.
 */
import type { TimeRange } from '../../timeline/coverage.js'
import { friendlyDateLabel, shortWeekday, WEEKDAY_WINDOW_DAYS, type FriendlyDateLabels } from '../../lib/friendly-date.js'
import { dayAtSameTime, localDayOffset, startOfLocalDay } from '../../lib/local-day.js'
import { buildHourGrid } from './calendar-grid.js'

/** How far back the month strip reaches by default. */
export const DEFAULT_MONTHS_BACK = 12
/** The ± stepper's step. */
export const STEP_MINUTES = 5

/** How close to the strip's far end counts as "reached it", in px. */
export const STRIP_END_THRESHOLD = 48

/** A horizontal strip scrolled to (within a thumb of) its far end. */
export function reachedStripEnd(offset: number, viewport: number, content: number): boolean {
  return content > 0 && offset + viewport >= content - STRIP_END_THRESHOLD
}

export interface MonthItem {
  /** Local first-of-month midnight. */
  readonly monthStartMs: number
  /** "dic", "nov 25" (the year, 2 digits, only when it differs). */
  readonly label: string
  /** "dicembre 2026". */
  readonly ariaLabel: string
  /** True when the footage answer says this month holds none (never for an unanswered one). */
  readonly disabled: boolean
}

function monthKey(ms: number): number {
  const d = new Date(ms)
  return d.getFullYear() * 12 + d.getMonth()
}

/**
 * The months the strip offers, newest first: the current month, then back
 * `monthsBack` months — extended to include `includeMs`'s month when that day
 * is older (a Library page can hold a day beyond the window).
 */
export function buildMonthStrip(input: {
  readonly nowMs: number
  readonly locale: string
  readonly footageDays: ReadonlySet<number> | null
  readonly monthsBack?: number
  readonly includeMs?: number
}): MonthItem[] {
  const now = new Date(input.nowMs)
  let back = input.monthsBack ?? DEFAULT_MONTHS_BACK
  if (input.includeMs !== undefined) {
    back = Math.max(back, monthKey(input.nowMs) - monthKey(input.includeMs))
  }
  const withFootage = new Set<number>()
  if (input.footageDays !== null) for (const day of input.footageDays) withFootage.add(monthKey(day))
  const items: MonthItem[] = []
  for (let k = 0; k <= back; k++) {
    const start = new Date(now.getFullYear(), now.getMonth() - k, 1, 0, 0, 0, 0)
    const year = start.getFullYear() !== now.getFullYear() ? ` ${String(start.getFullYear()).slice(2)}` : ''
    items.push({
      monthStartMs: start.getTime(),
      label: `${start.toLocaleDateString(input.locale, { month: 'short' }).replace('.', '')}${year}`,
      ariaLabel: start.toLocaleDateString(input.locale, { month: 'long', year: 'numeric' }),
      disabled: input.footageDays !== null && !withFootage.has(monthKey(start.getTime())),
    })
  }
  return items
}

export interface DayItem {
  /** Local midnight. */
  readonly dayMs: number
  readonly dayOfMonth: number
  /** "Today", "Yesterday", the weekday: the line above the number. */
  readonly caption: string
  readonly ariaLabel: string
  /** A dot: the footage answer names this day. Never true when unanswered. */
  readonly hasFootage: boolean
}

/**
 * The days of the month starting at `monthStartMs`, newest first; the current
 * month starts at today (no future day).
 */
export function buildDayStrip(input: {
  readonly monthStartMs: number
  readonly nowMs: number
  readonly locale: string
  readonly footageDays: ReadonlySet<number> | null
  readonly labels: FriendlyDateLabels
}): DayItem[] {
  const month = new Date(input.monthStartMs)
  const today = startOfLocalDay(input.nowMs)
  const lastOfMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const items: DayItem[] = []
  for (let n = lastOfMonth; n >= 1; n--) {
    const dayMs = new Date(month.getFullYear(), month.getMonth(), n, 0, 0, 0, 0).getTime()
    if (dayMs > today) continue
    const recent = localDayOffset(dayMs, input.nowMs) <= WEEKDAY_WINDOW_DAYS
    items.push({
      dayMs,
      dayOfMonth: n,
      caption: recent ? friendlyDateLabel(dayMs, input.nowMs, input.locale, input.labels) : shortWeekday(dayMs, input.locale),
      ariaLabel: new Date(dayMs).toLocaleDateString(input.locale, { weekday: 'long', day: 'numeric', month: 'long' }),
      hasFootage: input.footageDays?.has(dayMs) === true,
    })
  }
  return items
}

export interface HourItem {
  readonly hour: number
  /** Epoch of the hour's start. */
  readonly epoch: number
  /** The whole hour is after now: not selectable. */
  readonly disabled: boolean
  /** Fraction of the hour with footage, 0..1; 0 when coverage is unanswered. */
  readonly footage: number
}

/** The 24 hour bars of a day: footage fraction per hour from the coverage ranges. */
export function buildHourItems(
  dayMs: number,
  nowMs: number,
  coverage: readonly TimeRange[] | null,
): HourItem[] {
  return buildHourGrid(dayMs, nowMs).map((cell) => {
    const hourEnd = new Date(cell.epoch)
    hourEnd.setHours(cell.hour + 1)
    const end = hourEnd.getTime()
    let covered = 0
    for (const r of coverage ?? []) {
      const overlap = Math.min(r.endMs, end) - Math.max(r.startMs, cell.epoch)
      if (overlap > 0) covered += overlap
    }
    const span = end - cell.epoch
    return { hour: cell.hour, epoch: cell.epoch, disabled: cell.isFuture, footage: Math.min(1, covered / span) }
  })
}

/** The latest minute-of-day a day allows: the current minute today, else 23:59. */
export function maxMinutesFor(dayMs: number, nowMs: number): number {
  if (startOfLocalDay(dayMs) !== startOfLocalDay(nowMs)) return 24 * 60 - 1
  const now = new Date(nowMs)
  return now.getHours() * 60 + now.getMinutes()
}

/** A minute-of-day kept inside the day and out of the future. */
export function clampMinutes(minutes: number, dayMs: number, nowMs: number): number {
  return Math.max(0, Math.min(maxMinutesFor(dayMs, nowMs), minutes))
}

export function minutesOf(epochMs: number): number {
  const d = new Date(epochMs)
  return d.getHours() * 60 + d.getMinutes()
}

export function formatClock(minutes: number): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
}

/** Minute of day from `HH:MM`, or `null` when it is not a time — never a guess. */
export function minuteOfHhmm(value: string): number | null {
  const match = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(value)
  if (match === null) return null
  const h = Number(match[1])
  const m = Number(match[2])
  return h <= 23 && m <= 59 ? h * 60 + m : null
}

export type TimeChoice = { readonly kind: 'same' } | { readonly kind: 'custom'; readonly minutes: number }

/** The instant a commit goes to: the day at the playhead's time of day, or at the chosen minute. */
export function resolveCommitEpoch(input: {
  readonly dayMs: number
  readonly nowMs: number
  /** The playhead: "same time" means ITS time of day. */
  readonly referenceMs: number
  readonly time: TimeChoice
}): number {
  if (input.time.kind === 'same') return dayAtSameTime(input.referenceMs, input.dayMs, input.nowMs)
  const minutes = clampMinutes(input.time.minutes, input.dayMs, input.nowMs)
  const d = new Date(input.dayMs)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(minutes / 60), minutes % 60, 0, 0).getTime()
}

/**
 * What the commit button says it will do: "Ieri 07:15" (the caller prefixes
 * "Go to"); a date-only picker names just the day.
 */
export function commitSummary(input: {
  readonly mode: 'date' | 'datetime'
  readonly dayMs: number
  readonly nowMs: number
  readonly referenceMs: number
  readonly time: TimeChoice
  readonly locale: string
  readonly labels: FriendlyDateLabels
}): string {
  const day = friendlyDateLabel(input.dayMs, input.nowMs, input.locale, input.labels)
  if (input.mode === 'date') return day
  const epoch = resolveCommitEpoch(input)
  return `${day} ${formatClock(minutesOf(epoch))}`
}
