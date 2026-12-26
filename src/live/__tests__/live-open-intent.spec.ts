/** The press waits for its player, is taken once, and goes stale (planning#1652). */
import { describe, expect, it } from 'vitest'

import {
  cameraOfPath,
  LIVE_OPEN_INTENT_TTL_MS,
  noteLiveOpen,
  dropLiveOpen,
  noteLiveOpenFromPath,
  takeLiveOpen,
} from '../live-open-intent.js'

describe('takeLiveOpen', () => {
  it('hands the press to its camera, once', () => {
    noteLiveOpen(7, 'list', 1_000)
    expect(takeLiveOpen(8, 1_100)).toBeNull()
    expect(takeLiveOpen(7, 1_100)).toEqual({ deviceId: 7, origin: 'list', atMs: 1_000 })
    expect(takeLiveOpen(7, 1_200)).toBeNull()
  })

  it('the newest press wins', () => {
    noteLiveOpen(7, 'list', 1_000)
    noteLiveOpen(7, 'play', 9_000)
    expect(takeLiveOpen(7, 9_001)?.origin).toBe('play')
  })

  it('a press nobody answered is not charged to a later open', () => {
    noteLiveOpen(7, 'list', 0)
    expect(takeLiveOpen(7, LIVE_OPEN_INTENT_TTL_MS + 1)).toBeNull()
  })
})

it('a press the screen answered without a player is dropped, only for that camera', () => {
  noteLiveOpen(7, 'list')
  dropLiveOpen(8)
  expect(takeLiveOpen(7)?.origin).toBe('list')
  noteLiveOpen(7, 'list')
  dropLiveOpen(7)
  expect(takeLiveOpen(7)).toBeNull()
})

describe('cameraOfPath', () => {
  it.each([
    ['/camera/12', 12],
    ['/camera/12?t=5#x', 12],
    ['/landing/dominevo?t=camera:12', 12],
    ['/landing/dominevo?t=camera%3A12%401700000000000', 12],
    ['/camera/12/settings', null],
    ['/landing/dominevo?t=event:12', null],
    ['/events?t=camera:12', null],
    ['/', null],
  ])('%s', (path, expected) => {
    expect(cameraOfPath(path)).toBe(expected)
  })

  it('a link that opens no camera leaves the waiting press alone', () => {
    noteLiveOpen(7, 'list')
    noteLiveOpenFromPath('/events', 'link')
    expect(takeLiveOpen(7)?.origin).toBe('list')
    noteLiveOpenFromPath('/camera/7', 'notification')
    expect(takeLiveOpen(7)?.origin).toBe('notification')
  })
})
