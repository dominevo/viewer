/**
 * capturedLabel — the relative "when" of a stamp ("5m ago", a date past a week), shared by the rule
 * last-run line and the device info facts. Localised strings come through an injected translate fn
 * (i18next `t`-compatible), never a hardcoded literal; the keys are `v2.artifacts.time.*`.
 */
import type { Translate } from './export-format.js'
import { currentDateLocale } from '../lib/date-locale.js'

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

/**
 * "how long ago is this ABOUT" — on `capturedAt`, never `createdAt`. A timelapse
 * of yesterday rendered at 03:00 today is a picture of YESTERDAY, and dating it
 * by the render is how a gallery starts lying about what it shows.
 *
 * Beyond a week the relative form stops meaning anything ("9d ago"), so it
 * becomes a date.
 */
export function capturedLabel(capturedAt: number, now: number, t: Translate): string {
  const age = now - capturedAt
  if (age < 0) return t('v2.artifacts.time.now')
  if (age < MINUTE_MS) return t('v2.artifacts.time.now')
  if (age < HOUR_MS) return t('v2.artifacts.time.minutesAgo', { count: Math.floor(age / MINUTE_MS) })
  if (age < DAY_MS) return t('v2.artifacts.time.hoursAgo', { count: Math.floor(age / HOUR_MS) })
  if (age < 7 * DAY_MS) return t('v2.artifacts.time.daysAgo', { count: Math.floor(age / DAY_MS) })
  return new Date(capturedAt).toLocaleDateString(currentDateLocale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
