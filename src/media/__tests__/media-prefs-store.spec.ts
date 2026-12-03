import { describe, expect, it } from 'vitest'
import { DEFAULT_MEDIA_PREFS, parseMediaPrefs } from '../media-prefs-store.js'

describe('parseMediaPrefs', () => {
  it('reads the language preferences', () => {
    expect(parseMediaPrefs('{"autoplayNext":false,"audioLanguage":"it","subtitleLanguage":"en"}')).toEqual({
      autoplayNext: false,
      audioLanguage: 'it',
      subtitleLanguage: 'en',
    })
  })
  it('keeps a value saved before the languages existed', () => {
    expect(parseMediaPrefs('{"autoplayNext":false}')).toEqual({ autoplayNext: false, audioLanguage: '', subtitleLanguage: '' })
  })
  it('falls back to the default on garbage', () => {
    expect(parseMediaPrefs('nope')).toEqual(DEFAULT_MEDIA_PREFS)
  })
})
