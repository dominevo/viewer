import { expect, it } from 'vitest'

import { coerceHubWord, featuresOf, parseHubWord } from '../hub-word.js'

it('takes the words of a hub as they came, also one that this app does not know', () => {
  const word = { type: 'hubWord', features: ['auto', 'something-new'] }
  expect(coerceHubWord(word)).toEqual(word)
  expect(parseHubWord(JSON.stringify(word))).toEqual(word)
  expect(coerceHubWord({ type: 'hubWord', features: [] })).toEqual({ type: 'hubWord', features: [] })
})

it.each([null, 'auto', { features: ['auto'] }, { type: 'hubWord' }, { type: 'hubWord', features: [1] }])(
  'says nothing of a hub when it cannot read it: %j',
  (data) => {
    expect(coerceHubWord(data)).toBeNull()
    expect(parseHubWord(JSON.stringify(data))).toBeNull()
  },
)

it('takes no list that a hub would not send', () => {
  expect(featuresOf(Array.from({ length: 33 }, () => 'a'))).toBeNull()
  expect(featuresOf(['a'.repeat(65)])).toBeNull()
  expect(featuresOf([''])).toBeNull()
  expect(parseHubWord('{"type":"hubWord"')).toBeNull()
})
