/** planning#1794 — the app's half of the live picture it draws itself: the source, the page, the background, the window. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PIP_CONFIRM_TIMEOUT_MS } from '../../lib/pip-request.js'
import { log } from '../../lib/logger.js'
import type { HostPictureReport, HostPictureWord, PictureWant } from '../host-picture.js'
import { createNativePicture, PAGE_WANT_MS, type NativePictureController } from '../native-picture-controller.js'
import { LINE_AFTER_MS } from '../native-picture-log.js'

let words: HostPictureWord[] = []
let states: HostPictureReport[] = []
let drawn: unknown[] = []
let hidden = 0
let asked: string[] = []
let gaveUp = 0

const view = {
  handTicket: async () => undefined,
  handChannelAnswer: async () => undefined,
  reopen: async (intent: string) => void asked.push(`reopen:${intent}`),
  startPictureInPicture: async () => void asked.push('pip:start'),
  stopPictureInPicture: async () => void asked.push('pip:stop'),
  pictureInPictureRestored: async (isShown: boolean) => void asked.push(`restored:${isShown}`),
  stop: async () => undefined,
}

function picture(opensInPage = false, intent: 'play' | 'glance' = 'play'): NativePictureController {
  const made = createNativePicture({ camera: 7, opensInPage, intent }, () => Date.now())
  made.connect({
    say: (word) => void words.push(word),
    state: (report) => void states.push(report),
    drawn: (served) => void drawn.push(served),
    hidden: () => void (hidden += 1),
    gaveUp: () => void (gaveUp += 1),
  })
  made.attach(view)
  return made
}

const want = (more: Partial<PictureWant> = {}): PictureWant => ({
  type: 'picture.want', by: 'host', deviceId: 7, intent: 'play', quality: 'auto', muted: false, seq: 1, ...more,
})
const shows = { type: 'picture.pageShows', deviceId: 7 } as const

beforeEach(() => {
  vi.useFakeTimers()
  words = []
  states = []
  drawn = []
  hidden = 0
  asked = []
  gaveUp = 0
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('the source', () => {
  it('is there at once, with the intent of the opening, before any word of the page', () => {
    expect(picture(false, 'play').snapshot()).toMatchObject({ isOn: true, intent: 'play', camera: 7, isDrawing: true })
    expect(picture(false, 'glance').snapshot().intent).toBe('glance')
  })

  it('is not opened by a view that opens on a recording, until the page asks for the live picture', () => {
    const made = picture(true)
    expect(made.snapshot()).toMatchObject({ isOn: false, isDrawing: false })
    made.page(want({ by: 'page', muted: true }))
    expect(made.snapshot().isOn).toBe(false)
    made.page(want({ seq: 2, intent: 'glance' }))
    expect(made.snapshot()).toMatchObject({ isOn: true, intent: 'glance' })
  })

  it('stays, unheard, while the page makes its picture, and goes when the page has one', () => {
    const made = picture()
    made.page(want())
    made.page(want({ by: 'page', muted: true, seq: 2 }))
    expect(made.snapshot()).toMatchObject({ isOn: true, isPageMuted: true, isDrawing: false })
    made.page(shows)
    expect(made.snapshot().isOn).toBe(false)
  })

  it('is another one for another camera, opened by a person', () => {
    const made = picture(false, 'glance')
    made.heardState({ camera: 7, state: 'playing' })
    made.camera({ camera: 9, opensInPage: false, intent: 'play' })
    expect(made.snapshot()).toMatchObject({ camera: 9, isOn: true, intent: 'play' })
    words = []
    made.page(want({ deviceId: 9 }))
    expect(words).toEqual([])
  })

  it('takes no word of a page on another camera', () => {
    const made = picture()
    made.page(want({ deviceId: 8, by: 'page' }))
    expect(made.snapshot().isDrawing).toBe(true)
  })

  it('does not wake again once the camera played', () => {
    const made = picture()
    made.heardState({ camera: 7, state: 'playing' })
    expect(made.snapshot().intent).toBe('glance')
  })
})

describe('the words of the view', () => {
  it('reach the page with the number of its last want, and again to a page that asks later', () => {
    const made = picture()
    made.heardState({ camera: 7, state: 'playing' })
    made.heardAspect({ camera: 7, width: 800, height: 450 })
    expect(words.map((w) => [w.type, w.of])).toEqual([['picture.state', 0], ['picture.aspect', 0]])
    words = []
    made.page(want({ seq: 4 }))
    expect(words.map((w) => [w.type, w.of])).toEqual([['picture.state', 4], ['picture.aspect', 4]])
    expect(made.aspect()).toEqual({ width: 800, height: 450 })
  })

  it('are the state of the player, once for each change, while the picture is the app’s', () => {
    const made = picture()
    made.heardState({ camera: 7, state: 'connecting' })
    made.heardState({ camera: 7, state: 'loading' })
    made.heardState({ camera: 7, state: 'playing' })
    made.heardState({ camera: 7, state: 'playing' })
    expect(states).toEqual([{ state: 'connecting', retry: 'page' }, { state: 'playing' }])
    expect(drawn).toEqual([null])
    made.page(want({ by: 'page', muted: true }))
    made.heardState({ camera: 7, state: 'stalled' })
    expect(states).toHaveLength(2)
  })

  it('are the player’s state again when the page hands the picture back, with no new word', () => {
    const made = picture()
    made.heardState({ camera: 7, state: 'playing' })
    made.page(want({ by: 'page', muted: true }))
    made.page(want({ seq: 2 }))
    expect(states).toEqual([{ state: 'playing' }, { state: 'playing' }])
  })

  it('of a view that was let go are dropped', () => {
    const made = picture()
    made.heardState({ camera: 7, state: 'ended', reason: 'stopped' })
    made.background()
    made.heardState({ camera: 7, state: 'playing' })
    expect(states).toEqual([])
  })

  it('name the hub’s refusal of a ticket as the reason of the end', () => {
    const made = picture()
    made.refused('switched-off')
    made.heardState({ camera: 7, state: 'ended', reason: 'connection-lost' })
    expect(states).toEqual([{ state: 'error', message: 'switched-off', retry: 'never', isLong: true }])
  })

  it('forget a refused ticket once a picture is there: a later end says its own reason', () => {
    const made = picture()
    made.refused('switched-off')
    made.heardState({ camera: 7, state: 'playing' })
    made.heardState({ camera: 7, state: 'ended', reason: 'late' })
    expect(states.at(-1)).toEqual({ state: 'error', message: 'late', retry: 'page', isLong: true })
  })

  it('of the camera before are not credited to the new one', () => {
    const made = picture()
    made.camera({ camera: 9, opensInPage: false, intent: 'play' })
    made.heardState({ camera: 7, state: 'playing' })
    made.heardAspect({ camera: 7, width: 800, height: 450 })
    made.heardServed({ camera: 7, served: 'high', codecPath: 'as-is', reduced: null, profiles: ['high'], autoStep: null })
    made.heardSound({ camera: 7, on: true, reason: null })
    made.heardPresented({ camera: 7, momentMs: 1, streamMs: 1, sentAtMs: Date.now() })
    expect([words, states, drawn]).toEqual([[], [], []])
    expect(made.snapshot().intent).toBe('play')
  })

  it('take down the picture of a camera that may not be seen, until a person asks again', () => {
    const made = picture()
    made.heardState({ camera: 7, state: 'playing' })
    made.heardState({ camera: 7, state: 'ended', reason: 'revoked' })
    expect(made.snapshot().isOn).toBe(false)
    expect(hidden).toBe(1)
    made.retry()
    expect(made.snapshot()).toMatchObject({ isOn: true, intent: 'play' })
  })
})

describe('asking again', () => {
  it('is the view’s own: "Try again" wakes, the network coming back does not, and only after an end', () => {
    const made = picture()
    made.reconnect()
    expect(asked).toEqual([])
    made.retry()
    expect(asked).toEqual(['reopen:play'])
    made.heardState({ camera: 7, state: 'ended', reason: 'late' })
    made.reconnect()
    expect(asked).toEqual(['reopen:play', 'reopen:glance'])
  })

  it('goes on when the page ends, with the picture and its sound', () => {
    const made = picture()
    made.page(want())
    made.pageGone()
    expect(made.snapshot()).toMatchObject({ isOn: true, isPageMuted: false, isDrawing: true })
  })

  it('stays away when the page ends while it draws a recording, until the new page asks for it', () => {
    const made = picture()
    made.page(want({ by: 'page', muted: true }))
    made.page(shows)
    made.pageGone()
    expect(made.snapshot()).toMatchObject({ isOn: false, isDrawing: false })
    made.page(want({ intent: 'glance' }))
    expect(made.snapshot()).toMatchObject({ isOn: true, isPageMuted: false, isDrawing: true, intent: 'glance' })
  })

  it('stays unheard when the page ends before its recording is drawn', () => {
    const made = picture()
    made.page(want({ by: 'page', muted: true }))
    made.pageGone()
    expect(made.snapshot()).toMatchObject({ isOn: true, isPageMuted: true, isDrawing: false })
  })
})

describe('a page that does not speak of the picture', () => {
  it('has the app’s picture turned off, and the page plays alone', () => {
    const warn = vi.spyOn(log, 'warn')
    const made = picture()
    made.pageReady()
    vi.advanceTimersByTime(PAGE_WANT_MS - 1)
    expect(made.snapshot().isOn).toBe(true)
    vi.advanceTimersByTime(1)
    expect(made.snapshot()).toMatchObject({ isOn: false, isDrawing: false })
    expect(gaveUp).toBe(1)
    expect(warn.mock.calls.filter((call) => call[0] === 'live:picture')).toHaveLength(1)
  })

  it('is not one that asked in time', () => {
    const made = picture()
    made.pageReady()
    made.page(want())
    vi.advanceTimersByTime(PAGE_WANT_MS * 2)
    expect(made.snapshot().isOn).toBe(true)
    expect(gaveUp).toBe(0)
  })

  it('stays off for another camera of the same page, and not for a page loaded anew', () => {
    const made = picture()
    made.pageReady()
    vi.advanceTimersByTime(PAGE_WANT_MS)
    made.camera({ camera: 9, opensInPage: false, intent: 'play' })
    expect(made.snapshot()).toMatchObject({ camera: 9, isOn: false })
    made.pageLoading()
    expect(made.snapshot()).toMatchObject({ isOn: true, isDrawing: true, intent: 'glance' })
  })

  it('draws again for one that asks after all', () => {
    const made = picture()
    made.pageReady()
    vi.advanceTimersByTime(PAGE_WANT_MS)
    made.page(want())
    expect(made.snapshot()).toMatchObject({ isOn: true, isDrawing: true })
  })

  it('is the hub’s copy from the start, for the life of the player', () => {
    const made = picture()
    made.hubCopy()
    expect(made.snapshot()).toMatchObject({ isOn: false, isDrawing: false })
    made.pageLoading()
    made.camera({ camera: 9, opensInPage: false, intent: 'play' })
    expect(made.snapshot().isOn).toBe(false)
  })
})

describe('the background', () => {
  it('ends the source at once, and back in front asks without waking', () => {
    const made = picture()
    made.background()
    expect(made.snapshot().isOn).toBe(false)
    expect(hidden).toBe(1)
    made.foreground()
    expect(made.snapshot()).toMatchObject({ isOn: true, intent: 'glance' })
  })

  it('puts no poster over the page’s recording', () => {
    const made = picture()
    made.page(want({ by: 'page', muted: true }))
    made.page(shows)
    made.background()
    expect(hidden).toBe(0)
  })

  it('keeps the source while the picture is in its window, and ends it when the window goes', async () => {
    const made = picture()
    const answered = made.startPip()
    made.heardPip({ state: 'started' })
    await expect(answered).resolves.toBe('started')
    made.background()
    expect(made.snapshot().isOn).toBe(true)
    made.heardPip({ state: 'stopped' })
    expect(made.snapshot().isOn).toBe(false)
  })

  it('opens afresh at the return after a window that ended with the app away', async () => {
    const made = picture()
    const answered = made.startPip()
    made.heardPip({ state: 'started' })
    await answered
    made.background()
    made.heardPip({ state: 'stopped' })
    made.foreground()
    expect(made.snapshot()).toMatchObject({ isOn: true, intent: 'glance' })
    expect(asked).toEqual(['pip:start'])
  })

  it('brings back the app from the window, and closes the window', async () => {
    const made = picture()
    const answered = made.startPip()
    made.heardPip({ state: 'started' })
    await answered
    made.heardPip({ state: 'restore', camera: 7 })
    made.foreground()
    expect(asked).toEqual(['pip:start', 'restored:true', 'pip:stop'])
  })

  it('closes a window nobody asked for: today’s player opens none by itself', () => {
    const made = picture()
    made.heardPip({ state: 'started' })
    expect(asked).toEqual(['pip:stop'])
  })

  it('answers a request the system refuses, or does not answer', async () => {
    const made = picture()
    const refused = made.startPip()
    made.heardPip({ state: 'failed' })
    await expect(refused).resolves.toBe('unavailable')
    const silent = made.startPip()
    vi.advanceTimersByTime(PIP_CONFIRM_TIMEOUT_MS)
    await expect(silent).resolves.toBe('unconfirmed')
    const off = picture(true)
    await expect(off.startPip()).resolves.toBe('unavailable')
  })
})

describe('the line of an opening', () => {
  it('is written once, with the times, the delay of the bridge and the quality', () => {
    const info = vi.spyOn(log, 'info')
    const made = picture()
    vi.advanceTimersByTime(100)
    made.pageReady()
    made.heardState({ camera: 7, state: 'playing' })
    made.heardServed({ camera: 7, served: 'high', codecPath: 'as-is', reduced: null, profiles: ['high'], autoStep: null })
    made.heardPresented({ camera: 7, momentMs: 1, streamMs: 1, sentAtMs: Date.now() - 4 })
    vi.advanceTimersByTime(LINE_AFTER_MS)
    made.dispose()
    const lines = info.mock.calls.filter((call) => call[0] === 'live:picture').map((call) => call[2])
    expect(lines).toEqual([
      {
        deviceId: 7, firstPictureMs: 100, pageReadyMs: 100, bridgeMedianMs: 4, bridgeWorstMs: 4,
        bridgeSamples: 1, served: 'high', ended: null,
      },
    ])
  })
})
