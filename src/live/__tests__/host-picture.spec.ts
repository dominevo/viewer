/** planning#1794 — the words between the host's native live picture and the player page. */
import { describe, expect, it } from 'vitest'
import {
  HOST_PICTURE_GLOBAL,
  hostPictureScript,
  parseHostPictureWord,
  parsePictureMessage,
  pictureMomentAt,
} from '../host-picture.js'
import { buildPlayerEmbedConfig } from '../embed-player-config.js'

const presented = { type: 'picture.presented', deviceId: 7, of: 3, momentMs: 1_000, streamMs: 40, sentAtMs: 5_000 }

describe('a word of the host', () => {
  it.each([
    { type: 'picture.state', deviceId: 7, of: 3, state: 'playing' },
    { type: 'picture.state', deviceId: 7, of: 3, state: 'ended', reason: 'source-lost' },
    { type: 'picture.aspect', deviceId: 7, of: 3, width: 1920, height: 1080 },
    { type: 'picture.served', deviceId: 7, of: 3, served: 'low', codecPath: 'as-is', reduced: null, profiles: ['high', 'low'], autoStep: null },
    { type: 'picture.sound', deviceId: 7, of: 3, on: false, reason: 'no-track' },
    presented,
    { ...presented, momentMs: null },
  ])('is read as it is: $type', (word) => {
    expect(parseHostPictureWord(word)).toEqual(word)
  })

  it.each([
    null,
    'picture.state',
    {},
    { type: 'picture.state', deviceId: '7', state: 'playing' },
    { type: 'picture.state', deviceId: 7, of: 3, state: 'dancing' },
    { type: 'picture.state', deviceId: 7, of: 3, state: 'ended' },
    { type: 'picture.aspect', deviceId: 7, of: 3, width: 0, height: 1080 },
    { type: 'picture.served', deviceId: 7, of: 3, served: 4, codecPath: 'as-is', reduced: null, profiles: [], autoStep: null },
    { type: 'picture.served', deviceId: 7, of: 3, served: null, codecPath: 'as-is', reduced: null, profiles: ['huge'], autoStep: null },
    { type: 'picture.sound', deviceId: 7, of: 3, on: 'yes', reason: null },
    { ...presented, streamMs: Number.NaN },
    { ...presented, sentAtMs: undefined },
    { ...presented, momentMs: 'now' },
    { type: 'picture.dance', deviceId: 7 },
    { type: 'picture.state', deviceId: 7, state: 'playing' },
    { type: 'picture.state', deviceId: 7, of: -1, state: 'playing' },
  ])('that it does not know is refused: %j', (word) => {
    expect(parseHostPictureWord(word)).toBeNull()
  })

  it('reaches the page by a script that does nothing on a page without the receiver', () => {
    const said: unknown[] = []
    const word = { type: 'picture.state', deviceId: 7, of: 3, state: 'playing' } as const
    const script = hostPictureScript(word)
    const run = new Function('window', script)
    expect(() => run({})).not.toThrow()
    run({ [HOST_PICTURE_GLOBAL]: { say: (heard: unknown) => said.push(heard) } })
    expect(said).toEqual([word])
  })
})

describe('a message of the page', () => {
  const want = { type: 'picture.want', by: 'host', deviceId: 7, intent: 'play', quality: 'auto', muted: true, seq: 2 }

  it.each([want, { ...want, by: 'page', intent: 'glance', quality: 'mid', muted: false }, { type: 'picture.pageShows', deviceId: 7 }])(
    'is read by the host: %j',
    (message) => {
      expect(parsePictureMessage(JSON.stringify(message))).toEqual(message)
    },
  )

  it.each([
    'not json "picture.want"',
    JSON.stringify({ ...want, by: 'nobody' }),
    JSON.stringify({ ...want, intent: 'wake' }),
    JSON.stringify({ ...want, quality: 'huge' }),
    JSON.stringify({ ...want, muted: 1 }),
    JSON.stringify({ ...want, deviceId: -1 }),
    JSON.stringify({ ...want, seq: undefined }),
    JSON.stringify({ type: 'state', state: 'playing' }),
  ])('anything else is none: %s', (raw) => {
    expect(parsePictureMessage(raw)).toBeNull()
  })
})

describe('the moment of the picture on the screen', () => {
  const word = { momentMs: 10_000, sentAtMs: 5_000 }

  it('goes on from what was presented by the time since it was sent', () => {
    expect(pictureMomentAt(word, 5_120, 200)).toBe(10_120)
  })

  it('never runs ahead of it by more than the bound, nor back', () => {
    expect(pictureMomentAt(word, 9_000, 200)).toBe(10_200)
    expect(pictureMomentAt(word, 4_000, 200)).toBe(10_000)
  })

  it('is not known while the hub has not said', () => {
    expect(pictureMomentAt({ momentMs: null, sentAtMs: 5_000 }, 5_100, 200)).toBeNull()
  })
})

describe('the page configuration', () => {
  const input = { serverUrl: 'https://hub.test', token: 't', deviceId: 7, target: { kind: 'adaptive' }, muted: true, stats: false } as const

  it('names the host as the drawer only together with the media connection', () => {
    expect(buildPlayerEmbedConfig({ ...input, media: true, picture: 'host' })).toMatchObject({ picture: 'host' })
    expect(buildPlayerEmbedConfig({ ...input, picture: 'host' })).not.toHaveProperty('picture')
    expect(buildPlayerEmbedConfig({ ...input, media: true })).not.toHaveProperty('picture')
  })
})
