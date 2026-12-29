import { expect, it } from 'vitest'
import { NOTHING_KNOWN } from '../../../../src/live/live-open-report'
import { codecWord, howOfMedia, howOfPeer } from '../opening-words'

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

it('says how long the data channel took, of the opening it was made for only', () => {
  const opening = {
    connectedMs: 150, warmConnection: false, carrier: 'datachannel', openedMs: 170, firstPictureMs: 200, drawnMs: 220,
    codec: null, codecPath: null, reduced: null, served: null, attach: null, waitedFor: null, mediaSource: null,
  }
  const setUp = { offerMs: 5, answerMs: 80, openMs: 140 }
  const none = { channelOfferMs: null, channelAnswerMs: null, channelOpenMs: null }
  expect(howOfMedia(opening, setUp)).toMatchObject({
    carrier: 'datachannel', channelOfferMs: 5, channelAnswerMs: 80, channelOpenMs: 140,
  })
  expect(howOfMedia({ ...opening, warmConnection: true }, setUp)).toMatchObject({ carrier: 'datachannel', ...none })
  // The address changed to an https one since.
  expect(howOfMedia({ ...opening, carrier: 'websocket' }, setUp)).toMatchObject({ carrier: 'websocket', ...none })
})
