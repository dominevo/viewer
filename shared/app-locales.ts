/**
 * The ONE list of languages the viewer ships.
 *
 * A language is shipped when it is listed here AND has a `locales/<code>.json`
 * (`scripts/check-i18n.mjs` fails when the two disagree). Every type, parser,
 * picker and resource map that used to spell `'en' | 'it'` derives from this
 * list, so adding a language is one line here plus its catalog.
 *
 * Mirrors `SUPPORTED_LOCALES` of `@dominevo/types` (the hub's registry). The
 * published `@dominevo/types` the viewer pins does not export it yet, and this
 * module is shared with the embed player, which cannot import the barrel.
 * `app-locales.spec.ts` pins the helpers below and that every listed language
 * has its `locales/<code>.json` (and no other catalog exists).
 */
export const APP_LOCALES = ['en', 'it'] as const

export type AppLocale = (typeof APP_LOCALES)[number]

/** English is the mandatory base: every text has it beside the key. */
export const DEFAULT_APP_LOCALE: AppLocale = 'en'

export function isAppLocale(value: unknown): value is AppLocale {
  return typeof value === 'string' && (APP_LOCALES as readonly string[]).includes(value)
}

/** A BCP-47 tag (`it`, `it-IT`, `IT`) as a shipped locale, or `undefined`. */
export function appLocaleOf(tag: string | null | undefined): AppLocale | undefined {
  if (typeof tag !== 'string') return undefined
  const base = tag.slice(0, 2).toLowerCase()
  return isAppLocale(base) ? base : undefined
}
