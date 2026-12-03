import { describe, expect, it } from 'vitest'
import { chooseTracks, languageName, normalizeLanguage, SPEED_OPTIONS, speedLabel, trackLabel } from '../media-tracks.js'

const fallback = (n: number): string => `Track ${n}`

describe('normalizeLanguage', () => {
  it('maps three-letter and regional codes to the two-letter one', () => {
    expect(normalizeLanguage('ita')).toBe('it')
    expect(normalizeLanguage('fre')).toBe('fr')
    expect(normalizeLanguage('en-US')).toBe('en')
  })
  it('treats undetermined and empty as unknown', () => {
    expect(normalizeLanguage('und')).toBeNull()
    expect(normalizeLanguage('')).toBeNull()
    expect(normalizeLanguage(undefined)).toBeNull()
  })
})

describe('trackLabel', () => {
  it('names the language readably', () => {
    expect(trackLabel({ index: 0, language: 'ita' }, 'en', fallback)).toBe('Italian')
  })
  it('appends a title that says more than the language', () => {
    expect(trackLabel({ index: 1, language: 'en', title: 'Commentary' }, 'en', fallback)).toBe('English · Commentary')
    expect(trackLabel({ index: 1, language: 'en', title: 'English' }, 'en', fallback)).toBe('English')
  })
  it('falls back to the title, then to a numbered track', () => {
    expect(trackLabel({ index: 2, title: 'Director' }, 'en', fallback)).toBe('Director')
    expect(trackLabel({ index: 2 }, 'en', fallback)).toBe('Track 3')
  })
  it('names a language in the requested locale', () => {
    expect(languageName('en', 'it')).toBe('Inglese')
  })
})

describe('chooseTracks', () => {
  const audioTracks = [
    { index: 0, language: 'eng' },
    { index: 1, language: 'ita' },
  ]
  const textTracks = [
    { index: 0, language: 'eng' },
    { index: 1, language: 'ita' },
  ]
  it('picks the preferred audio language when the file has it, subtitles off', () => {
    expect(chooseTracks({ audioTracks, textTracks, preferredAudio: 'it', preferredSubtitle: 'en' })).toEqual({ audio: 1, text: null })
  })
  it('turns subtitles on in the preferred language when the audio is absent', () => {
    expect(chooseTracks({ audioTracks, textTracks, preferredAudio: 'fr', preferredSubtitle: 'it' })).toEqual({ audio: null, text: 1 })
  })
  it('leaves audio on default and subtitles off when neither is present', () => {
    expect(chooseTracks({ audioTracks, textTracks, preferredAudio: 'fr', preferredSubtitle: 'de' })).toEqual({ audio: null, text: null })
  })
  it('does nothing without a preference', () => {
    expect(chooseTracks({ audioTracks, textTracks, preferredAudio: '', preferredSubtitle: '' })).toEqual({ audio: null, text: null })
  })
})

describe('speed options', () => {
  it('run from 0.5x to 2x and include normal speed', () => {
    expect(SPEED_OPTIONS[0]).toBe(0.5)
    expect(SPEED_OPTIONS[SPEED_OPTIONS.length - 1]).toBe(2)
    expect(SPEED_OPTIONS).toContain(1)
    expect(speedLabel(1.25)).toBe('1.25×')
  })
})
