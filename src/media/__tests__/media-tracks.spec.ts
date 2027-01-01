import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SelectedTrackType } from 'react-native-video'
import {
  applyPreferences,
  audioSelection,
  chooseTracks,
  languageName,
  normalizeLanguage,
  pipAvailable,
  pipOnLeave,
  PREFERRED_LANGUAGES,
  SPEED_OPTIONS,
  speedLabel,
  subtitleStyleFor,
  textSelection,
  trackLabel,
} from '../media-tracks.js'
import { tableLanguageName, TABLE_LANGUAGES } from '../language-names.js'
import { parseSummary } from '../media-model.js'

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

describe('chooseTracks language matching', () => {
  it('matches a regional track to a plain preference and the reverse', () => {
    const tracks = [{ index: 4, language: 'en-US' }]
    expect(chooseTracks({ audioTracks: tracks, textTracks: [], preferredAudio: 'en', preferredSubtitle: '' }).audio).toBe(4)
    expect(chooseTracks({ audioTracks: [{ index: 2, language: 'en' }], textTracks: [], preferredAudio: 'en-GB', preferredSubtitle: '' }).audio).toBe(2)
  })
  it('never matches an undetermined track', () => {
    const tracks = [{ index: 0, language: 'und' }]
    expect(chooseTracks({ audioTracks: tracks, textTracks: tracks, preferredAudio: 'und', preferredSubtitle: 'und' })).toEqual({ audio: null, text: null })
  })
})

describe('applyPreferences', () => {
  const audioTracks = [
    { index: 0, language: 'eng', selected: true },
    { index: 1, language: 'ita' },
  ]
  const textTracks = [{ index: 0, language: 'ita' }]
  const base = { audioTracks, textTracks, preferredAudio: 'it', preferredSubtitle: '', current: { audio: null, text: null } }
  it('waits for the stored preferences', () => {
    expect(applyPreferences({ ...base, picked: false, hydrated: false })).toEqual({ audio: null, text: null })
  })
  it('applies them once hydrated, or when the tracks arrive later', () => {
    expect(applyPreferences({ ...base, picked: false, hydrated: true })).toEqual({ audio: 1, text: null })
    expect(applyPreferences({ ...base, audioTracks: [], preferredAudio: 'fr', preferredSubtitle: 'it', picked: false, hydrated: true })).toEqual({
      audio: null,
      text: 0,
    })
  })
  it('keeps the file default audio when no preference matches', () => {
    expect(applyPreferences({ ...base, preferredAudio: 'fr', picked: false, hydrated: true })).toEqual({ audio: 0, text: null })
  })
  it('never overrides a manual pick, on load, on tracks or on hydration', () => {
    const current = { audio: 0, text: null }
    expect(applyPreferences({ ...base, current, picked: true, hydrated: true })).toEqual(current)
    expect(applyPreferences({ ...base, current, picked: true, hydrated: false })).toEqual(current)
  })
})

describe('track selection props', () => {
  it('maps off to DISABLED and a pick to INDEX', () => {
    expect(textSelection(null)).toEqual({ type: SelectedTrackType.DISABLED })
    expect(textSelection(2)).toEqual({ type: SelectedTrackType.INDEX, value: 2 })
    expect(audioSelection(null)).toBeUndefined()
    expect(audioSelection(1)).toEqual({ type: SelectedTrackType.INDEX, value: 1 })
  })
})

describe('picture in picture', () => {
  it('is offered on iOS only', () => {
    expect(pipAvailable('ios')).toBe(true)
    expect(pipAvailable('android')).toBe(false)
    expect(pipAvailable('web')).toBe(false)
  })
  it('starts on leaving only while playing', () => {
    expect(pipOnLeave('ios', false, false)).toBe(true)
    expect(pipOnLeave('ios', true, false)).toBe(false)
    expect(pipOnLeave('ios', false, true)).toBe(false)
    expect(pipOnLeave('android', false, false)).toBe(false)
  })
})

describe('parseSummary overview', () => {
  const row = { id: 'e1', kind: 'episode', title: 'Pilot', addedAt: 1 }
  it('returns the overview when the hub sends it, null otherwise', () => {
    expect(parseSummary({ ...row, overview: 'A start.' })?.overview).toBe('A start.')
    expect(parseSummary(row)?.overview).toBeNull()
  })
})

describe('subtitleStyleFor', () => {
  it('styles the size on Android and leaves the system captions elsewhere', () => {
    expect(subtitleStyleFor('android', 'small')?.fontSize).toBeLessThan(subtitleStyleFor('android', 'large')?.fontSize ?? 0)
    expect(subtitleStyleFor('ios', 'large')).toBeUndefined()
    expect(subtitleStyleFor('web', 'large')).toBeUndefined()
  })
})

// The phone's JS engine has no `Intl.DisplayNames`: the offered languages are named from a table.
describe('languageName with no Intl.DisplayNames', () => {
  beforeEach(() => {
    vi.stubGlobal('Intl', { ...Intl, DisplayNames: undefined })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  it('names every offered language, in English and in Italian', () => {
    for (const code of [...PREFERRED_LANGUAGES, 'pl', 'tr', 'sv', 'el', 'hi', 'id', 'th', 'uk', 'vi']) {
      for (const locale of ['en', 'it']) expect(languageName(code, locale)).not.toBe(code.toUpperCase())
    }
    expect(languageName('jpn', 'it-IT')).toBe('Giapponese')
    expect(languageName('ja', 'en-US')).toBe('Japanese')
  })
  it('reads another app language in English, and keeps an unlisted code as the code', () => {
    expect(languageName('ja', 'fr')).toBe('Japanese')
    expect(languageName('qq', 'en')).toBe('QQ')
  })
})

// Files carry ISO 639-2 codes, terminologic and bibliographic: every language the table names must be reached by them.
describe('the three-letter codes a file carries', () => {
  const CODES: Readonly<Record<string, readonly string[]>> = {
    ar: ['ara'], cs: ['ces', 'cze'], da: ['dan'], de: ['deu', 'ger'], el: ['ell', 'gre'], en: ['eng'], es: ['spa'], fi: ['fin'],
    fr: ['fra', 'fre'], he: ['heb'], hi: ['hin'], hu: ['hun'], id: ['ind'], it: ['ita'], ja: ['jpn'], ko: ['kor'], nb: ['nob'],
    nl: ['nld', 'dut'], nn: ['nno'], no: ['nor'], pl: ['pol'], pt: ['por'], ro: ['ron', 'rum'], ru: ['rus'], sv: ['swe'],
    th: ['tha'], tr: ['tur'], uk: ['ukr'], vi: ['vie'], zh: ['zho', 'chi'],
  }
  it('leads each to its two-letter code, and to a name in both languages', () => {
    for (const [two, threes] of Object.entries(CODES)) {
      for (const three of threes) {
        expect(normalizeLanguage(three)).toBe(two)
        for (const locale of ['en', 'it']) expect(tableLanguageName(two, locale)).not.toBeNull()
      }
    }
    expect([...TABLE_LANGUAGES].sort()).toEqual(Object.keys(CODES).sort())
  })
  it('reads a code that names an object member as a code', () => {
    for (const code of ['constructor', 'toString', 'valueOf']) expect(normalizeLanguage(code)).toBe(code.toLowerCase())
    expect(languageName('constructor', 'en')).toBe('CONSTRUCTOR')
  })
})
