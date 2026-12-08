/**
 * friendly-date — the ONE caption rule for a calendar day.
 *
 * The camera page's date chip, the date picker sheet and the Library's date
 * chip each spelled a day their own way (a bare day number, "Mon 20 Oct", a
 * panel title). One rule now, in the app's language (`useDateLocale()`):
 *
 *   today -> "Today", yesterday -> "Yesterday", up to 6 days back -> the short
 *   weekday ("tue"), older -> day + short month ("3 Dec"), and the year only
 *   when it differs from the current one ("3 Dec 2025").
 */
import { localDayOffset } from './local-day.js'

export interface FriendlyDateLabels {
  readonly today: string
  readonly yesterday: string
}

/** Days back a weekday still names the day unambiguously. */
export const WEEKDAY_WINDOW_DAYS = 6

/** The short weekday of a day, without the abbreviation dot some locales add. */
export function shortWeekday(dayMs: number, locale: string): string {
  return new Date(dayMs).toLocaleDateString(locale, { weekday: 'short' }).replace('.', '')
}

export function friendlyDateLabel(
  dayMs: number,
  nowMs: number,
  locale: string,
  labels: FriendlyDateLabels,
): string {
  const offset = localDayOffset(dayMs, nowMs)
  if (offset === 0) return labels.today
  if (offset === 1) return labels.yesterday
  if (offset <= WEEKDAY_WINDOW_DAYS) return shortWeekday(dayMs, locale)
  const sameYear = new Date(dayMs).getFullYear() === new Date(nowMs).getFullYear()
  return new Date(dayMs).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
}

export interface LibraryDateLabels {
  readonly today: string
  readonly yesterday: string
  /** What the chip reads when no day is picked (a page that allows "every day"). */
  readonly allDates: string
}

/**
 * The Library chip's words: the shared caption rule (`friendlyDateLabel`), or
 * `allDates` when no day is picked.
 */
export function libraryDateLabel(
  dayMs: number | null,
  nowMs: number,
  locale: string,
  labels: LibraryDateLabels,
): string {
  if (dayMs === null) return labels.allDates
  return friendlyDateLabel(dayMs, nowMs, locale, labels)
}
