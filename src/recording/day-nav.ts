import { compactDateLabel, friendlyDateLabel } from '../lib/friendly-date.js'

/** The captions of the theater date selector. */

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
