import { describe, expect, it } from 'vitest'
import {
  customColumns,
  nextSpan,
  orientationOf,
  parseSpan,
  resolveSpans,
  sameSpans,
  setSpan,
  snapSpan,
  spanLabel,
  spanOf,
  spansFor,
  withSpans,
} from '../wall-spans.js'

describe('customColumns', () => {
  it('never fewer than two, so two cameras can still differ in width', () => {
    expect(customColumns(1, 'portrait')).toBe(2)
    expect(customColumns(2, 'landscape')).toBe(2)
  })
  it('is capped by the orientation', () => {
    expect(customColumns(9, 'portrait')).toBe(2)
    expect(customColumns(9, 'landscape')).toBe(4)
    expect(customColumns(3, 'landscape')).toBe(3)
  })
})

describe('parseSpan / resolveSpans / withSpans', () => {
  it('keeps only 2x1, 1x2 and 2x2', () => {
    expect(parseSpan({ cw: 1, ch: 1 })).toBeNull()
    expect(parseSpan({ cw: 3, ch: 1 })).toBeNull()
    expect(parseSpan('x')).toBeNull()
    expect(parseSpan({ cw: 2, ch: 1 })).toEqual({ cw: 2, ch: 1 })
  })
  it('reads one orientation, tolerating garbage', () => {
    const stored = { portrait: { '1': { cw: 2, ch: 2 }, '2': { cw: 9, ch: 9 } }, landscape: 'x' }
    expect(resolveSpans(stored, 'portrait')).toEqual({ '1': { cw: 2, ch: 2 } })
    expect(resolveSpans(stored, 'landscape')).toEqual({})
    expect(resolveSpans(undefined, 'portrait')).toEqual({})
  })
  it('replaces one orientation and leaves the other', () => {
    const stored = { landscape: { '1': { cw: 2, ch: 1 } } }
    expect(withSpans(stored, 'portrait', { '2': { cw: 1, ch: 2 } })).toEqual({
      landscape: { '1': { cw: 2, ch: 1 } },
      portrait: { '2': { cw: 1, ch: 2 } },
    })
  })
  it('stores nothing when every size is the default', () => {
    expect(withSpans({ portrait: { '1': { cw: 2, ch: 1 } } }, 'portrait', {})).toBeUndefined()
  })
})

describe('span map helpers', () => {
  it('setSpan stores non-default sizes and removes 1x1', () => {
    const a = setSpan({}, 7, { cw: 2, ch: 1 })
    expect(spanOf(a, 7)).toEqual({ cw: 2, ch: 1 })
    expect(setSpan(a, 7, { cw: 1, ch: 1 })).toEqual({})
    expect(spanOf({}, 7)).toEqual({ cw: 1, ch: 1 })
  })
  it('spansFor drops cameras that left the wall', () => {
    expect(spansFor({ '1': { cw: 2, ch: 1 }, '2': { cw: 2, ch: 2 } }, [2])).toEqual({ '2': { cw: 2, ch: 2 } })
  })
  it('sameSpans compares sizes', () => {
    expect(sameSpans({ '1': { cw: 2, ch: 1 } }, { '1': { cw: 2, ch: 1 } })).toBe(true)
    expect(sameSpans({ '1': { cw: 2, ch: 1 } }, { '1': { cw: 1, ch: 2 } })).toBe(false)
    expect(sameSpans({}, { '1': { cw: 2, ch: 1 } })).toBe(false)
  })
  it('labels', () => {
    expect(spanLabel({ cw: 2, ch: 1 })).toBe('2×1')
  })
})

describe('nextSpan', () => {
  it('cycles 1x1 -> 2x1 -> 1x2 -> 2x2 -> 1x1', () => {
    const seen: string[] = []
    let s = { cw: 1, ch: 1 } as ReturnType<typeof nextSpan>
    for (let i = 0; i < 4; i++) {
      s = nextSpan(s)
      seen.push(spanLabel(s))
    }
    expect(seen).toEqual(['2×1', '1×2', '2×2', '1×1'])
  })
})

describe('snapSpan', () => {
  const start = { cw: 1, ch: 1 } as const
  it('snaps to the nearest cell', () => {
    expect(snapSpan(start, 40, 0, 100, 100)).toEqual({ cw: 1, ch: 1 })
    expect(snapSpan(start, 60, 0, 100, 100)).toEqual({ cw: 2, ch: 1 })
    expect(snapSpan(start, 60, 70, 100, 100)).toEqual({ cw: 2, ch: 2 })
  })
  it('shrinks back and never leaves 1..2', () => {
    expect(snapSpan({ cw: 2, ch: 2 }, -80, -10, 100, 100)).toEqual({ cw: 1, ch: 2 })
    expect(snapSpan(start, 900, 900, 100, 100)).toEqual({ cw: 2, ch: 2 })
    expect(snapSpan({ cw: 2, ch: 2 }, -900, -900, 100, 100)).toEqual({ cw: 1, ch: 1 })
  })
  it('a zero-size track leaves the span alone', () => {
    expect(snapSpan({ cw: 2, ch: 1 }, 50, 50, 0, 0)).toEqual({ cw: 2, ch: 1 })
  })
})

describe('orientationOf', () => {
  it('a square counts as landscape', () => {
    expect(orientationOf(100, 100)).toBe('landscape')
    expect(orientationOf(390, 844)).toBe('portrait')
  })
})
