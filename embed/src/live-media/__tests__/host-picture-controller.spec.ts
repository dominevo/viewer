/** planning#1794 — what the page makes of the host's words, and what it asks of the host. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PictureMessage } from '../../../../src/live/host-picture'
import { parsePlayerPageConfig } from '../../embed/player-config'
import { createHostPicture, type HostPictureController, STILL_AFTER_MS } from '../host-picture-controller'

const posted: PictureMessage[] = []
const states: object[] = []
const served: unknown[] = []

function picture(opensInPage = false, hasHostSound = true): HostPictureController {
  const made = createHostPicture({ deviceId: 7, opensInPage, hasHostSound, post: (m) => void posted.push(m), now: () => Date.now() })
  made.listen({
    state: (report) => void states.push(report),
    served: (...args) => void served.push(args),
    sound: () => undefined,
  })
  made.person({ muted: false, quality: 'mid', isAsked: true })
  return made
}

/** `of`: the want of the page the word answers; by default one that no test reaches. */
const LATEST = 1_000
const state = (word: string, more: object = {}): object => ({ type: 'picture.state', deviceId: 7, of: LATEST, state: word, ...more })
const presented = (streamMs: number, momentMs: number | null = 100): object => ({
  type: 'picture.presented', deviceId: 7, of: LATEST, momentMs, streamMs, sentAtMs: Date.now(),
})
const want = { type: 'picture.want', by: 'host', deviceId: 7, intent: 'play', quality: 'mid', muted: false, seq: expect.any(Number) }
const lastSeq = (): number => posted.flatMap((m) => (m.type === 'picture.want' ? [m.seq] : [])).at(-1) ?? 0

beforeEach(() => {
  vi.useFakeTimers()
  posted.length = 0
  states.length = 0
  served.length = 0
})
afterEach(() => void vi.useRealTimers())

describe('what is asked of the host', () => {
  it('is said once, and again only when it changes or the picture is asked for again', () => {
    const made = picture()
    made.person({ muted: false, quality: 'mid', isAsked: true })
    expect(posted).toEqual([want])
    made.person({ muted: true, quality: 'auto', isAsked: false })
    expect(posted.at(-1)).toEqual({ ...want, muted: true, quality: 'auto', intent: 'glance' })
    made.again()
    expect(posted).toHaveLength(3)
  })

  it('mutes the host while the page is to draw, and says when the page does', () => {
    const made = picture()
    made.recorded(true)
    expect(posted.at(-1)).toEqual({ ...want, by: 'page', muted: true })
    made.pageShows()
    expect(posted.at(-1)).toEqual({ type: 'picture.pageShows', deviceId: 7 })
    const count = posted.length
    made.pageShows()
    made.person({ muted: false, quality: 'mid', isAsked: true })
    expect(posted).toHaveLength(count)
  })

  it('says again that the page shows when it goes back to it before the host did', () => {
    const made = picture()
    made.recorded(true)
    made.pageShows()
    made.recorded(false)
    expect(posted.at(-1)).toEqual(want)
    made.recorded(true)
    expect(posted.slice(-2)).toEqual([{ ...want, by: 'page', muted: true }, { type: 'picture.pageShows', deviceId: 7 }])
  })

  it('of a page opened on a recording is the page, which says when its picture is there', () => {
    const made = picture(true)
    expect(posted).toEqual([{ ...want, by: 'page', muted: true }])
    expect(made.snapshot().phase).toBe('page')
    made.pageShows()
    expect(posted.at(-1)).toEqual({ type: 'picture.pageShows', deviceId: 7 })
  })
})

/** planning#1368 — a host whose picture cannot be heard. */
describe('the sound of a host that plays none', () => {
  const listens = { muted: false, quality: 'mid', isAsked: true } as const
  const isMuted = { ...listens, muted: true }

  it('is the page’s, with the host’s picture there until the page has its own, and back when it is off', () => {
    const made = picture(false, false)
    made.person(isMuted)
    made.say({ ...state('playing'), of: lastSeq() })
    expect(made.snapshot().phase).toBe('host')
    made.person(listens)
    expect(made.snapshot().phase).toBe('to-page')
    expect(posted.at(-1)).toEqual({ ...want, by: 'page', muted: true })
    made.pageShows()
    expect(made.snapshot().phase).toBe('page')
    made.person(isMuted)
    expect(made.snapshot().phase).toBe('to-host')
    expect(posted.at(-1)).toEqual({ ...want, muted: true })
    made.say({ ...state('playing'), of: lastSeq() })
    expect(made.snapshot().phase).toBe('host')
  })

  it('never asks the host to be heard, and keeps the page for a talk after the sound is off', () => {
    const made = picture(false, false)
    made.talking(true)
    made.pageShows()
    made.person(isMuted)
    expect(made.snapshot().phase).toBe('page')
    made.talking(false)
    expect(made.snapshot().phase).toBe('to-host')
    expect(posted.filter((m) => m.type === 'picture.want' && !m.muted)).toEqual([])
  })
})

describe("the host's words", () => {
  it('are the states the page already tells', () => {
    const made = picture()
    for (const word of ['connecting', 'waking', 'loading', 'converting', 'stalled', 'reconnecting', 'playing']) made.say(state(word))
    made.say(state('ended', { reason: 'late' }))
    made.say(state('ended', { reason: 'source-lost' }))
    const connecting = { state: 'connecting', retry: 'page' }
    expect(states).toEqual([
      connecting, { ...connecting, isWaking: true }, connecting, connecting, connecting, connecting,
      { state: 'playing' },
      { state: 'error', message: 'late', retry: 'page', isLong: true },
      { state: 'error', message: 'source-lost', retry: 'page' },
    ])
  })

  it('of another camera, unknown, or of a view that was let go are dropped', () => {
    const made = picture()
    made.say({ ...state('playing'), deviceId: 8 })
    made.say(state('dancing'))
    made.say(state('ended', { reason: 'stopped' }))
    expect(states).toEqual([])
  })

  it('are not heard while the picture is the page’s, and the old ones do not bring the host back', () => {
    const made = picture()
    made.say(state('playing'))
    made.recorded(true)
    made.pageShows()
    made.say(state('ended', { reason: 'late' }))
    made.recorded(false)
    expect(made.snapshot().phase).toBe('to-host')
    expect(states).toEqual([{ state: 'playing' }])
    made.say(state('playing'))
    expect(made.snapshot().phase).toBe('host')
  })

  it('are said again when the page goes back before it had a picture', () => {
    const made = picture()
    made.say(state('playing'))
    made.recorded(true)
    made.recorded(false)
    expect(states).toEqual([{ state: 'playing' }, { state: 'playing' }])
  })

  it('name the shape and the quality of the picture', () => {
    const made = picture()
    made.say({ type: 'picture.aspect', deviceId: 7, of: LATEST, width: 800, height: 400 })
    made.say({ type: 'picture.served', deviceId: 7, of: LATEST, served: 'low', codecPath: 'as-is', reduced: 'link-slow', profiles: [], autoStep: null })
    expect(made.snapshot().aspect).toBe(2)
    expect(served).toEqual([['low', 'link-slow']])
  })
})

describe('a word that answers an older want', () => {
  it('does not end the way back to the host: the playing of a source already let go', () => {
    const made = picture()
    const old = lastSeq()
    made.recorded(true)
    made.pageShows()
    made.recorded(false)
    expect(made.snapshot().phase).toBe('to-host')
    made.say({ ...state('playing'), of: old })
    expect(made.snapshot().phase).toBe('to-host')
    made.say({ ...state('playing'), of: lastSeq() })
    expect(made.snapshot().phase).toBe('host')
  })

  it('is dropped whatever it says, and every want has a higher number', () => {
    const made = picture()
    const first = lastSeq()
    made.again()
    expect(lastSeq()).toBeGreaterThan(first)
    made.say({ ...state('playing'), of: first })
    expect(states).toEqual([])
  })
})

describe('the picture on the screen', () => {
  it('moves while words of it come, and stands when none does or the state says so', () => {
    const made = picture()
    expect(made.snapshot().isMoving).toBe(false)
    made.say(state('playing'))
    // A camera of less than a picture a second: the same one, said again every 100 ms, must not blink.
    for (let said = 0; said < 30; said += 1) {
      made.say(presented(1))
      vi.advanceTimersByTime(100)
      expect(made.snapshot().isMoving).toBe(true)
    }
    vi.advanceTimersByTime(STILL_AFTER_MS)
    expect(made.snapshot().isMoving).toBe(false)
    made.say(presented(2))
    made.say(state('stalled'))
    expect(made.snapshot().isMoving).toBe(false)
  })

  it('stands while stalled, though the same picture is still said, and moves when it plays again', () => {
    const made = picture()
    made.say(state('playing'))
    made.say(presented(1))
    made.say(state('stalled'))
    made.say(presented(1))
    expect(made.snapshot().isMoving).toBe(false)
    made.say(state('playing'))
    made.say(presented(2))
    expect(made.snapshot().isMoving).toBe(true)
  })

  it('has a moment no further on than the bound, and none while it does not play', () => {
    const made = picture()
    made.say(presented(1, 5_000))
    expect(made.momentMs()).toBeNull()
    made.say(state('playing'))
    vi.advanceTimersByTime(3_000)
    expect(made.momentMs()).toBe(5_200)
  })
})

describe('the page configuration', () => {
  const raw = { serverUrl: 'https://hub.test', token: 't', deviceId: 7, target: { kind: 'adaptive' }, muted: true, media: true }

  it('keeps the word that the host draws, and refuses another', () => {
    expect(parsePlayerPageConfig({ ...raw, picture: 'host' })).toMatchObject({ ok: true, config: { picture: 'host' } })
    expect(parsePlayerPageConfig({ ...raw, picture: 'page' })).toMatchObject({ ok: false })
  })
})
