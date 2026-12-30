import { expect, it } from 'vitest'

import en from '../../../locales/en.json'
import it_ from '../../../locales/it.json'
import {
  coerceLiveNotes,
  liveNoteTexts,
  parseLiveNotes,
  qualityNoteOf,
  recordedNoteOf,
  soundNoteKey,
  soundNoteOf,
} from '../live-notes.js'

it('says why the picture is smaller, and nothing where that passes by itself', () => {
  expect(qualityNoteOf('link-slow')).toBe('link-slow')
  expect(qualityNoteOf('detection-busy')).toBe('detection-busy')
  expect(qualityNoteOf('conversion-starting')).toBeNull()
  expect(qualityNoteOf(null)).toBeNull()
})

it('reads the page’s notes, and drops a word it does not know', () => {
  const notes = { deviceId: 7, quality: 'link-slow', sound: 'sound-blocked', recorded: 'recorded-failed', recording: 'record-blocked' }
  const said = { type: 'liveNotes', ...notes }
  expect(coerceLiveNotes(said)).toEqual(notes)
  expect(parseLiveNotes(JSON.stringify(said))).toEqual(notes)
  expect(coerceLiveNotes({ ...said, quality: 'news', sound: 'noise', recorded: 'tape', recording: 'film' })).toEqual({
    deviceId: 7, quality: null, sound: null, recorded: null, recording: null,
  })
  expect(coerceLiveNotes({ ...said, deviceId: '7' })).toBeNull()
  expect(coerceLiveNotes({ ...said, type: 'state' })).toBeNull()
  expect(parseLiveNotes('{"type":"liveNotes"')).toBeNull()
})

it.each([
  ['heard', null, ['sound'], null],
  ['muted', null, [], null],
  ['waiting', null, ['sound'], null],
  ['blocked', null, ['sound'], 'sound-blocked'],
  // The camera has none: as with the other player, there is nothing to say.
  ['silent', 'no-track', ['auto', 'sound'], null],
  // A hub that cannot send sound answers the same.
  ['silent', 'no-track', ['auto'], 'sound-not-offered'],
  ['silent', 'no-track', null, null],
  ['silent', 'no-picture', ['auto'], null],
  ['silent', 'rate', ['sound'], null],
  ['silent', 'codec', ['sound'], 'sound-unplayable'],
  ['silent', 'no config', ['sound'], 'sound-unplayable'],
  ['silent', 'no usable config', ['sound'], 'sound-unplayable'],
  ['silent', 'unsupported-codec', ['sound'], 'sound-unplayable'],
  ['silent', 'failed', ['sound'], 'sound-failed'],
  ['failed', 'cannot keep up', ['sound'], 'sound-failed'],
  ['ended', null, ['sound'], null],
])('sound that is %s (%s) on a hub with %j: %s', (state, reason, features, note) => {
  expect(soundNoteOf({ state, reason }, features)).toBe(note)
})

it.each([
  ['command-unsupported', 'recorded-not-offered'],
  ['not-found', 'recorded-not-allowed'],
  ['scope', 'recorded-not-allowed'],
  ['busy', 'recorded-failed'],
])('a recording refused with %s: %s', (word, note) => {
  expect(recordedNoteOf(word)).toBe(note)
})

it('has no sentence for a sound that waits for a touch: the speaker says it', () => {
  expect(soundNoteKey('sound-blocked')).toBeNull()
  expect(soundNoteKey('sound-failed')).toBe('v2.live.note.soundFailed')
})

it('has a text for each note in both languages', () => {
  const textsOf = (note: object): string[] => Object.keys(note).map((name) => `v2.live.note.${name}`).sort()
  const used = Object.values(liveNoteTexts((key) => key)).filter((key) => key.startsWith('v2.live.note.')).sort()
  expect(textsOf(en.v2.live.note)).toEqual(used)
  expect(textsOf(it_.v2.live.note)).toEqual(used)
})
