/**
 * not-reported — the hub's "this device has not said" text, recognised.
 *
 * A device whose state is unknown has its caption sent as NOT_REPORTED, the
 * localized "—" (`sameInEveryLocale('—')` in `@dominevo/types`). Operator
 * decision 2026-12-20: such a caption is not drawn at all, for every device type.
 *
 * Source of truth: `isNotReported` of `@dominevo/types` (the hub). The viewer
 * must take values from `@dominevo/types/client` only, and 0.1.122 does not
 * export it there, so this is the same predicate over the shipped locales.
 * TODO(Server): export `NOT_REPORTED` / `isNotReported` from `/client`, then
 * delete this file.
 */
import type { HeroText } from '@dominevo/types'
import { APP_LOCALES } from '../../shared/app-locales.js'

const NOT_REPORTED_TEXT = '—'

/** True only when EVERY locale says "—": a partially localized dash is real text. */
export function isNotReportedText(text: HeroText): boolean {
  return APP_LOCALES.every((locale) => text[locale] === NOT_REPORTED_TEXT)
}
