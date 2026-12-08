import { compactDateLabel, friendlyDateLabel } from '../lib/friendly-date.js'

/** Day-navigation helpers for the theater date selector. */

/**
 * The instant on `targetDayMidnightEpoch`'s day at the SAME time-of-day as
 * `currentEpoch`. Clamped to `nowMs` when that would land in the future (e.g.
 * picking "today" at a time-of-day not yet reached).
 */
export function dayAtSameTime(currentEpoch: number, targetDayMidnightEpoch: number, nowMs: number): number {
  const cur = new Date(currentEpoch)
  const target = new Date(targetDayMidnightEpoch)
  target.setHours(cur.getHours(), cur.getMinutes(), cur.getSeconds(), cur.getMilliseconds())
  const t = target.getTime()
  return t > nowMs ? nowMs : t
}

/**
 * The date chip's caption: the one app-wide rule (`friendlyDateLabel`) with the
 * camera page's own words for today and yesterday.
 */
export function dateLabel(
  dayFromMs: number,
  nowMs: number,
  t: (key: string) => string,
  /** The app's language (`useDateLocale()`), never the runtime's. */
  locale: string,
): string {
  return friendlyDateLabel(dayFromMs, nowMs, locale, {
    today: t('v2.theater.today'),
    yesterday: t('v2.theater.yesterday'),
  })
}

/** The date chip's caption on a bar that has little room (`compactDateLabel`). */
export function dateCompactCaption(
  dayFromMs: number,
  nowMs: number,
  t: (key: string) => string,
  locale: string,
): string {
  return compactDateLabel(dayFromMs, nowMs, locale, {
    today: t('v2.theater.today'),
    yesterday: t('v2.theater.yesterdayShort'),
  })
}
