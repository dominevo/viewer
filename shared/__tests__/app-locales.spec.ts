/**
 * The one list of shipped languages: its helpers, and that it agrees with the
 * catalogs on disk (a language is shipped when it is listed AND has a file).
 */
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { APP_LOCALES, DEFAULT_APP_LOCALE, appLocaleOf, isAppLocale } from '../app-locales.js'

const LOCALES_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'locales')

describe('isAppLocale', () => {
  it('accepts exactly the shipped codes', () => {
    for (const code of APP_LOCALES) expect(isAppLocale(code)).toBe(true)
    expect(isAppLocale('de')).toBe(false)
    expect(isAppLocale('IT')).toBe(false)
    expect(isAppLocale(undefined)).toBe(false)
    expect(isAppLocale(1)).toBe(false)
  })
})

describe('appLocaleOf', () => {
  it('reads the language part of a tag, any case', () => {
    expect(appLocaleOf('it')).toBe('it')
    expect(appLocaleOf('it-IT')).toBe('it')
    expect(appLocaleOf('EN_gb')).toBe('en')
  })

  it('answers undefined for an unshipped, empty or missing tag', () => {
    expect(appLocaleOf('de-DE')).toBeUndefined()
    expect(appLocaleOf('')).toBeUndefined()
    expect(appLocaleOf(undefined)).toBeUndefined()
    expect(appLocaleOf(null)).toBeUndefined()
  })
})

describe('APP_LOCALES vs locales/', () => {
  it('has a catalog file for every listed language, and the default is listed', () => {
    for (const code of APP_LOCALES) expect(existsSync(join(LOCALES_DIR, `${code}.json`))).toBe(true)
    expect(APP_LOCALES).toContain(DEFAULT_APP_LOCALE)
  })

  it('has no catalog file outside the list', () => {
    const onDisk = readdirSync(LOCALES_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -5))
    expect([...onDisk].sort()).toEqual([...APP_LOCALES].sort())
  })
})
