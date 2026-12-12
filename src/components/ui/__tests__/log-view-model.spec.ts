import { describe, expect, it } from 'vitest'
import { TAIL_THRESHOLD, distanceFromEnd, filterLogLines, nextFollow, shortTime, type LogViewLine } from '../log-view-model.js'

const line = (id: string, level: LogViewLine['level'], message = id, scope?: string): LogViewLine => ({
  id, level, message, time: '2026-12-13T10:20:30.500Z', ...(scope !== undefined ? { scope } : {}),
})
const lines = [line('e', 'error'), line('w', 'warn'), line('i', 'info', 'started', 'orchestrator'), line('d', 'debug')]

describe('filterLogLines', () => {
  it('shows the level and worse', () => {
    expect(filterLogLines(lines, 'error').map((l) => l.id)).toEqual(['e'])
    expect(filterLogLines(lines, 'warn').map((l) => l.id)).toEqual(['e', 'w'])
    expect(filterLogLines(lines, 'debug')).toHaveLength(4)
  })

  it('filters by text over the message and the scope', () => {
    expect(filterLogLines(lines, 'debug', 'START').map((l) => l.id)).toEqual(['i'])
    expect(filterLogLines(lines, 'debug', 'orchestr').map((l) => l.id)).toEqual(['i'])
    expect(filterLogLines(lines, 'error', 'started')).toEqual([])
  })
})

describe('follow the tail', () => {
  it('the toggle flips it', () => {
    expect(nextFollow(true, { type: 'toggle' })).toBe(false)
    expect(nextFollow(false, { type: 'toggle' })).toBe(true)
  })

  it('scrolling away stops following, reaching the end resumes', () => {
    expect(nextFollow(true, { type: 'scroll', distanceFromEnd: TAIL_THRESHOLD + 1 })).toBe(false)
    expect(nextFollow(true, { type: 'scroll', distanceFromEnd: 0 })).toBe(true)
    expect(nextFollow(false, { type: 'scroll', distanceFromEnd: TAIL_THRESHOLD })).toBe(true)
  })

  it('measures the distance from the end, never negative', () => {
    expect(distanceFromEnd(1000, 400, 500)).toBe(100)
    expect(distanceFromEnd(300, 400, 0)).toBe(0)
  })
})

describe('shortTime', () => {
  it('shortens an ISO time and leaves other text alone', () => {
    expect(shortTime('2026-12-13T10:20:30.500Z')).toBe('10:20:30')
    expect(shortTime('yesterday')).toBe('yesterday')
  })
})
