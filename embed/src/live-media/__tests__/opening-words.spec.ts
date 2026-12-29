import { expect, it } from 'vitest'
import { NOTHING_KNOWN } from '../../../../src/live/live-open-report'
import { codecWord, howOfPeer } from '../opening-words'

it.each([
  ['avc1.640028', 'h264'],
  ['video/H264', 'h264'],
  ['hvc1.1.6.L120.90', 'h265'],
  ['hev1.1.6.L93.B0', 'h265'],
  ['video/H265', 'h265'],
  ['video/VP8', null],
  [null, null],
])('%s is %s', (codec, word) => {
  expect(codecWord(codec)).toBe(word)
})

it('a peer that cannot say its codec leaves everything unknown', () => {
  expect(howOfPeer(null)).toEqual(NOTHING_KNOWN)
})
