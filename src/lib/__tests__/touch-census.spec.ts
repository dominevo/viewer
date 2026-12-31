/**
 * The touch census of a camera page (planning#1777): counts what reaches the app, writes one line per visit and a
 * second one only when the counts disagree. It separates the possible causes at the next occurrence.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  CENSUS_AFTER_ACTIVE_MS,
  appStateChanged,
  noteGestureBegin,
  notePlayerTouch,
  noteRawTouch,
  noteResponderTouch,
  noteTopScreen,
  openCameraVisit,
  resetTouchCensus,
} from '../touch-census.js'
import { setModalOpen } from '../open-modals.js'
import { log } from '../logger.js'

vi.mock('../logger.js', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

const lines = (): [string, string, Record<string, unknown>][] => vi.mocked(log.info).mock.calls as never

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(100_000)
  vi.mocked(log.info).mockClear()
  resetTouchCensus()
  appStateChanged('active')
})

afterEach(() => vi.useRealTimers())

describe('the line of a camera page visit', () => {
  it('carries the counts, the times, the modals and the screen, written when the app becomes inactive', () => {
    noteTopScreen('/camera/7')
    openCameraVisit(7)
    noteRawTouch()
    noteResponderTouch()
    noteGestureBegin()
    notePlayerTouch()
    const close = setModalOpen('menu')
    vi.advanceTimersByTime(3_000)
    appStateChanged('inactive')
    close()
    expect(lines()).toHaveLength(1)
    expect(lines()[0]).toEqual([
      'live:pip',
      'touch census',
      {
        tags: { deviceId: 7 },
        when: 'inactive',
        rawTouches: 1,
        responderCalls: 1,
        gestureBegins: 1,
        playerTouches: 1,
        sinceActiveS: 3,
        lastTouchBeforeMs: 3_000,
        leftBefore: 'never',
        leftForMs: null,
        modals: ['menu'],
        screen: '/camera/7',
      },
    ])
  })

  it('is written 20 s in when the app stays, and again at the first departure after it', () => {
    openCameraVisit(7)
    noteRawTouch()
    noteResponderTouch()
    vi.advanceTimersByTime(CENSUS_AFTER_ACTIVE_MS)
    expect(lines()).toHaveLength(1)
    expect(lines()[0]?.[2]).toMatchObject({ when: '20s' })
    noteRawTouch()
    noteResponderTouch()
    vi.advanceTimersByTime(1_000)
    appStateChanged('inactive')
    appStateChanged('background')
    expect(lines()).toHaveLength(2)
    expect(lines()[1]?.[2]).toMatchObject({ when: 'inactive', rawTouches: 2, lastTouchBeforeMs: 1_000 })
  })

  it('starts again at the return, saying how the app was left and for how long', () => {
    openCameraVisit(7)
    noteRawTouch()
    noteResponderTouch()
    appStateChanged('inactive')
    appStateChanged('background')
    vi.advanceTimersByTime(60_000)
    expect(lines()).toHaveLength(1)
    appStateChanged('active')
    vi.advanceTimersByTime(CENSUS_AFTER_ACTIVE_MS)
    expect(lines()[1]?.[2]).toMatchObject({ rawTouches: 0, responderCalls: 0, leftBefore: 'background', leftForMs: 60_000 })
  })

  it('a page that only lost the foreground for a moment says inactive', () => {
    openCameraVisit(7)
    appStateChanged('inactive')
    vi.advanceTimersByTime(400)
    appStateChanged('active')
    vi.advanceTimersByTime(CENSUS_AFTER_ACTIVE_MS)
    expect(lines()[1]?.[2]).toMatchObject({ leftBefore: 'inactive', leftForMs: 400 })
  })

  it('has no timer while the app is away', () => {
    openCameraVisit(7)
    appStateChanged('background')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('says nothing for a page that is not a camera page, or one already closed', () => {
    openCameraVisit(7)()
    vi.advanceTimersByTime(CENSUS_AFTER_ACTIVE_MS)
    appStateChanged('inactive')
    expect(lines()).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('counts from the opening of the page', () => {
    noteRawTouch()
    openCameraVisit(7)
    vi.advanceTimersByTime(CENSUS_AFTER_ACTIVE_MS)
    expect(lines()[0]?.[2]).toMatchObject({ rawTouches: 0 })
  })
})

const census = (): Record<string, unknown>[] => lines().filter((line) => line[1] === 'touch census').map((line) => line[2])
const flicker = (afterMs: number): void => {
  vi.advanceTimersByTime(afterMs)
  appStateChanged('inactive')
  vi.advanceTimersByTime(400)
  appStateChanged('active')
}

describe('a page that stops taking touches', () => {
  it('after three departures in 25 s, says so when it is closed by hand much later', () => {
    openCameraVisit(7)
    noteRawTouch()
    flicker(5_000)
    noteRawTouch()
    flicker(8_000)
    noteRawTouch()
    flicker(10_000)
    vi.advanceTimersByTime(90_000)
    appStateChanged('inactive')
    expect(census().at(-1)).toMatchObject({ when: 'inactive', rawTouches: 0, lastTouchBeforeMs: null, sinceActiveS: 90 })
  })

  it('says it at a later departure after 20 s without touches, but not after a short one', () => {
    openCameraVisit(7)
    vi.advanceTimersByTime(CENSUS_AFTER_ACTIVE_MS)
    flicker(1_000)
    const written = census().length
    flicker(5_000)
    expect(census()).toHaveLength(written)
    vi.advanceTimersByTime(25_000)
    appStateChanged('inactive')
    expect(census()).toHaveLength(written + 1)
  })

  it('writes at most five lines for one page', () => {
    openCameraVisit(7)
    for (let i = 0; i < 12; i += 1) flicker(30_000)
    expect(census().length).toBeLessThanOrEqual(5)
  })

  it('keeps room for the 20 s line and the departure after it', () => {
    openCameraVisit(7)
    for (let i = 0; i < 8; i += 1) {
      flicker(19_000)
      vi.advanceTimersByTime(1)
    }
    vi.advanceTimersByTime(CENSUS_AFTER_ACTIVE_MS)
    appStateChanged('inactive')
    expect(census().at(-2)).toMatchObject({ when: '20s' })
    expect(census().at(-1)).toMatchObject({ when: 'inactive' })
    expect(census().length).toBeLessThanOrEqual(5)
  })

  it('counts its lines again for the next camera page', () => {
    const close = openCameraVisit(7)
    for (let i = 0; i < 12; i += 1) flicker(30_000)
    close()
    vi.mocked(log.info).mockClear()
    openCameraVisit(8)
    vi.advanceTimersByTime(1_000)
    appStateChanged('inactive')
    expect(census()).toHaveLength(1)
  })

  it('checks for a disagreement at the departure too', () => {
    openCameraVisit(7)
    vi.advanceTimersByTime(CENSUS_AFTER_ACTIVE_MS)
    noteRawTouch()
    appStateChanged('inactive')
    expect(lines().filter((line) => line[1] === 'touch census disagreement')).toHaveLength(1)
  })
})

describe('the disagreement line', () => {
  const visit = (acts: () => void): [string, string, Record<string, unknown>][] => {
    openCameraVisit(7)
    acts()
    vi.advanceTimersByTime(CENSUS_AFTER_ACTIVE_MS)
    return lines().slice(1)
  }

  it('is absent when the counts agree, a quiet page included', () => {
    expect(visit(() => {})).toEqual([])
  })

  it('names raw touches that reached no responder', () => {
    expect(visit(noteRawTouch)).toEqual([['live:pip', 'touch census disagreement', { tags: { deviceId: 7 }, kinds: ['no-responder-call'] }]])
  })

  it('names gestures that began with no raw touch', () => {
    expect(visit(noteGestureBegin)[0]?.[2]).toMatchObject({ kinds: ['gesture-without-raw-touch'] })
  })
})
