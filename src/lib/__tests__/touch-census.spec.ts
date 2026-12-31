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

  it('is written 20 s in when the app stays, and once only', () => {
    openCameraVisit(7)
    vi.advanceTimersByTime(CENSUS_AFTER_ACTIVE_MS)
    appStateChanged('inactive')
    expect(lines()).toHaveLength(1)
    expect(lines()[0]?.[2]).toMatchObject({ when: '20s', lastTouchBeforeMs: null })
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
