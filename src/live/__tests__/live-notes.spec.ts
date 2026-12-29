import { expect, it } from 'vitest'

import en from '../../../locales/en.json'
import it_ from '../../../locales/it.json'
import { coerceLiveNotes, liveNoteTexts, parseLiveNotes, qualityNoteOf } from '../live-notes.js'

it('says why the picture is smaller, and nothing where that passes by itself', () => {
  expect(qualityNoteOf('link-slow')).toBe('link-slow')
  expect(qualityNoteOf('detection-busy')).toBe('detection-busy')
  expect(qualityNoteOf('conversion-starting')).toBeNull()
  expect(qualityNoteOf(null)).toBeNull()
})

it('reads the page’s notes, and drops a word it does not know', () => {
  const said = { type: 'liveNotes', deviceId: 7, quality: 'link-slow' }
  expect(coerceLiveNotes(said)).toEqual({ deviceId: 7, quality: 'link-slow' })
  expect(parseLiveNotes(JSON.stringify(said))).toEqual({ deviceId: 7, quality: 'link-slow' })
  expect(coerceLiveNotes({ ...said, quality: 'news' })).toEqual({ deviceId: 7, quality: null })
  expect(coerceLiveNotes({ ...said, deviceId: '7' })).toBeNull()
  expect(coerceLiveNotes({ ...said, type: 'state' })).toBeNull()
  expect(parseLiveNotes('{"type":"liveNotes"')).toBeNull()
})

it('has a text for each note in both languages', () => {
  const textsOf = (note: object): string[] => Object.keys(note).map((name) => `v2.live.note.${name}`).sort()
  const used = Object.values(liveNoteTexts((key) => key)).sort()
  expect(textsOf(en.v2.live.note)).toEqual(used)
  expect(textsOf(it_.v2.live.note)).toEqual(used)
})
