/** planning#1368: every word for a talk that failed has a sentence, in both languages, and nothing else is shown. */
import { expect, it } from 'vitest'
import en from '../../../locales/en.json'
import it_ from '../../../locales/it.json'
import { talkErrorKey, talkNoteOf, talkNoteTexts } from '../talk-notes.js'

const textIn = (table: object) => (key: string): string => {
  const found = key.split('.').reduce<unknown>((at, part) => Reflect.get(Object(at), part), table)
  if (typeof found !== 'string') throw new Error(`no text for ${key}`)
  return found
}

it('has a sentence for every word, in both languages', () => {
  const texts = [talkNoteTexts(textIn(en)), talkNoteTexts(textIn(it_))]
  for (const table of texts) {
    expect(Object.keys(table)).toHaveLength(9)
    // What each says is told apart from the others.
    expect(new Set(Object.values(table)).size).toBe(9)
  }
})

it('takes only the words it knows', () => {
  expect(talkNoteOf('talk-busy')).toBe('talk-busy')
  for (const word of ['toString', 'busy', 7, null, undefined]) expect(talkNoteOf(word)).toBeNull()
})

it('any other failure has the sentence it always had', () => {
  expect(talkErrorKey('talk-ended')).toBe('v2.live.talk.ended')
  expect(talkErrorKey('intercom error')).toBe('v2.cameraDetail.talkFailed')
})
