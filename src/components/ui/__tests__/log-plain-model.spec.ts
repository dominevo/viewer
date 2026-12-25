import { describe, expect, it } from 'vitest'
import {
  appendLogText,
  earlierWanted,
  findMatches,
  followAfterScroll,
  matchFrom,
  matchPosition,
  MAX_MATCHES,
  plainLogLines,
  plainRows,
  prependLogText,
  ROW_CHARS,
  rowMarks,
  stepMatch,
  type PlainLogLine,
} from '../log-plain-model.js'

const text = (lines: readonly PlainLogLine[]): string => lines.map((l) => l.text).join('\n')

describe('plain log text', () => {
  it('reads the same whole or in pieces, wherever a piece is cut', () => {
    const whole = 'first\r\nsecond\n\nfourth line\nlast'
    for (let cut = 0; cut <= whole.length; cut += 1) {
      const head = whole.slice(0, cut)
      const tail = whole.slice(cut)
      expect(text(appendLogText(plainLogLines(head), tail))).toBe(whole)
      expect(text(prependLogText(plainLogLines(tail), head))).toBe(whole)
    }
  })

  it('keeps the id of a line it already had, so the reader stays where they were', () => {
    const start = plainLogLines('b\nc')
    const more = appendLogText(prependLogText(start, 'a\n'), 'c2\nd')
    expect(more.map((l) => l.text)).toEqual(['a', 'b', 'cc2', 'd'])
    expect(more.find((l) => l.text === 'b')?.id).toBe(start[0]?.id)
    expect(more.find((l) => l.text === 'cc2')?.id).toBe(start[1]?.id)
    const ids = more.map((l) => l.id)
    expect([...ids].sort((a, b) => a - b)).toEqual(ids)
  })
})

describe('plainRows', () => {
  it('drops the carriage return and the empty line after the last newline', () => {
    expect(plainRows(plainLogLines('a\r\n\nb\n')).map((r) => r.text)).toEqual(['a', '', 'b'])
    expect(plainRows(plainLogLines(''))).toEqual([])
  })

  it('cuts a very long line without breaking a character', () => {
    const line = `${'x'.repeat(ROW_CHARS - 1)}\u{1F600}${'y'.repeat(ROW_CHARS)}`
    const rows = plainRows(plainLogLines(line))
    expect(rows.length).toBeGreaterThan(1)
    expect(rows.map((r) => r.text).join('')).toBe(line)
    expect(rows[0]?.text.endsWith('\u{1F600}')).toBe(true)
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length)
  })
})

describe('search', () => {
  const lines = plainLogLines('Error one error\nnothing\nan ERROR.\nd.t')

  it('finds every occurrence whatever the case, and reads the query as plain text', () => {
    expect(findMatches(lines, 'error').map((m) => [m.lineIndex, m.start])).toEqual([[0, 0], [0, 10], [2, 3]])
    expect(findMatches(lines, 'd.t')).toHaveLength(1)
    expect(findMatches(lines, '(')).toEqual([])
    expect(findMatches(lines, '')).toEqual([])
  })

  it('stops at a limit', () => {
    expect(findMatches(plainLogLines('a'.repeat(MAX_MATCHES + 50)), 'a')).toHaveLength(MAX_MATCHES)
  })

  it('steps round, starts at the reader, and holds its match when lines arrive on both sides', () => {
    const found = findMatches(lines, 'error')
    expect(stepMatch(found, 2, 1)).toBe(0)
    expect(stepMatch(found, 0, -1)).toBe(2)
    expect(stepMatch([], 0, 1)).toBe(-1)
    expect(matchFrom(found, 1)).toBe(2)
    expect(matchFrom(found, 3)).toBe(2)
    expect(matchFrom([], 0)).toBe(-1)
    const kept = found[2]
    const grown = findMatches(appendLogText(prependLogText(lines, 'error 0\n'), '\nerror 9'), 'error')
    expect(kept === undefined ? -1 : matchPosition(grown, kept)).toBe(3)
  })

  it('marks a match that a long line cut in two on both rows', () => {
    const long = plainLogLines(`${'x'.repeat(ROW_CHARS - 2)}error`)
    const rows = plainRows(long)
    const found = findMatches(long, 'error')
    const marks = rowMarks(rows, found)
    expect(marks.get(rows[0]?.key ?? '')).toEqual([{ start: ROW_CHARS - 2, end: ROW_CHARS, match: 0 }])
    expect(marks.get(rows[1]?.key ?? '')).toEqual([{ start: 0, end: 3, match: 0 }])
  })
})

describe('scrolling', () => {
  it('stops following only when the person goes up, and resumes at the end', () => {
    expect(followAfterScroll(true, { from: 500, to: 300, distanceFromEnd: 200 })).toBe(false)
    // More text arrived below: the distance grew, the reader did not move.
    expect(followAfterScroll(true, { from: 500, to: 500, distanceFromEnd: 200 })).toBe(true)
    expect(followAfterScroll(false, { from: 500, to: 700, distanceFromEnd: 0 })).toBe(true)
    expect(followAfterScroll(false, { from: 500, to: 600, distanceFromEnd: 300 })).toBe(false)
  })

  it('wants earlier lines only near the top and going up', () => {
    expect(earlierWanted({ from: 400, to: 100, distanceFromEnd: 9000 })).toBe(true)
    expect(earlierWanted({ from: 0, to: 0, distanceFromEnd: 9000 })).toBe(false)
    expect(earlierWanted({ from: 0, to: 100, distanceFromEnd: 9000 })).toBe(false)
  })
})
