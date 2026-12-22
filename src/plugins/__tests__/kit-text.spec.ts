import i18next from 'i18next'
import { beforeAll, describe, expect, it } from 'vitest'

import { kitText } from '../kit-text.js'

beforeAll(async () => {
  await i18next.init({
    lng: 'en',
    resources: { en: { translation: { 'more_one': '+{{count}} more event', 'more_other': '+{{count}} more events', greet: 'Hi {{name}}' } } },
    interpolation: { escapeValue: false },
  })
})

describe('kitText', () => {
  const t = (key: string, options: Parameters<Parameters<typeof kitText>[0]>[1]): string => i18next.t(key, options)

  it('fills the slots of the catalog text and of the fallback', () => {
    expect(kitText(t, 'greet', 'Hello {{name}}', { name: 'Kitchen' })).toBe('Hi Kitchen')
    expect(kitText(t, 'unknown.key', 'Hello {{name}}', { name: 'Kitchen' })).toBe('Hello Kitchen')
  })

  it('a count picks the plural form the catalog has', () => {
    expect(kitText(t, 'more', 'x', { count: 1 })).toBe('+1 more event')
    expect(kitText(t, 'more', 'x', { count: 3 })).toBe('+3 more events')
  })

  it('without vars it is the old two-argument lookup, and the fallback cannot be overridden by a var', () => {
    expect(kitText(t, 'unknown.key', 'Plain')).toBe('Plain')
    expect(kitText(t, 'unknown.key', 'Plain', { defaultValue: 'Other' })).toBe('Plain')
  })
})
