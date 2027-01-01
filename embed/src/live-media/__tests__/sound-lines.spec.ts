import type { SoundNews } from '@dominevo/ui-library/media-player'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createSoundLines } from '../sound-lines'

const REPORT: SoundNews['report'] = {
  askedMs: 5, heardAfterMs: null, offsetMs: null, restarts: 0, stalls: 2, stalledMs: 700, longestStallMs: 500,
  holes: 1, holeMs: 20, longestHoleMs: 20, quiets: 2, quietMs: 700, longestQuietMs: 500, heldMs: null, lateBunches: 0,
  longestLateMs: 0,
}
const news = (state: SoundNews['state'], reason: string | null = null): SoundNews => ({
  state, reason, isThere: true, isServed: true, report: REPORT,
})
let lines: unknown[] = []
const post = (data: Readonly<Record<string, unknown>>): void => void lines.push([data.verdict, data.reason])

beforeEach(() => {
  lines = []
  vi.useFakeTimers()
})
afterEach(() => void vi.useRealTimers())

it('says a moment after it was asked for how it stands, then only what changes', () => {
  const sound = createSoundLines(post)
  sound.news(news('waiting'))
  sound.news(news('blocked'))
  vi.advanceTimersByTime(1_900)
  expect(lines).toEqual([])
  vi.advanceTimersByTime(200)
  expect(lines).toEqual([['blocked', null]])
  sound.news(news('waiting'))
  sound.news(news('heard'))
  sound.news(news('waiting'))
  sound.news(news('heard'))
  sound.news(news('failed', 'cannot keep up'))
  expect(lines.slice(1)).toEqual([['heard', null], ['failed', 'cannot keep up']])
})

it('says also that it still waits: that is the sound that never comes', () => {
  createSoundLines(post).news(news('waiting'))
  vi.advanceTimersByTime(2_100)
  expect(lines).toEqual([['waiting', null]])
})

it('says nothing of a view that is muted, and one last line of one that was not', () => {
  const sound = createSoundLines(post)
  sound.news(news('muted'))
  vi.advanceTimersByTime(5_000)
  expect(lines).toEqual([])
  sound.news(news('waiting'))
  sound.news(news('muted'))
  sound.news(news('ended'))
  vi.advanceTimersByTime(5_000)
  expect(lines).toEqual([['muted', null]])
})

it('carries how often and how long the sound stood still', () => {
  let said: Readonly<Record<string, unknown>> = {}
  createSoundLines((data) => void (said = data)).news(news('heard'))
  vi.advanceTimersByTime(2_100)
  expect(said).toMatchObject({ stalls: 2, stalledMs: 700, longestStallMs: 500, holes: 1 })
})

it('says the same state again when the clock brings a new report', () => {
  const sound = createSoundLines(post)
  sound.news(news('heard'))
  vi.advanceTimersByTime(2_100)
  sound.news(news('heard'))
  sound.news({ ...news('heard'), isAgain: true })
  expect(lines).toEqual([['heard', null], ['heard', null]])
})
