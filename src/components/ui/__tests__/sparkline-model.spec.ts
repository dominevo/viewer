import { describe, expect, it } from 'vitest'
import { sparkFilled, sparkGeometry } from '../sparkline-model.js'

describe('sparkGeometry', () => {
  it('draws nothing for an empty or all-null series', () => {
    expect(sparkGeometry([], 100, 20, 2).paths).toEqual([])
    expect(sparkGeometry([null, null], 100, 20, 2)).toEqual({ paths: [], dots: [], last: null })
  })

  it('cuts the line at a null: two runs, no segment across the gap, no zero', () => {
    const g = sparkGeometry([1, 2, null, 3, 4], 100, 20, 0)
    expect(g.paths).toHaveLength(2)
    expect(g.paths[0]).toMatch(/^M0 20 L25 /)
    expect(g.paths[1]).toMatch(/^M75 /)
  })

  it('a lone sample between gaps is a dot', () => {
    const g = sparkGeometry([1, null, 2, null, 3], 100, 20, 0)
    expect(g.paths).toEqual([])
    expect(g.dots).toHaveLength(3)
  })

  it('a flat series sits on the middle line; the max is at the top', () => {
    expect(sparkGeometry([5, 5, 5], 100, 20, 0).paths[0]).toBe('M0 10 L50 10 L100 10')
    expect(sparkGeometry([0, 10], 100, 20, 0).paths[0]).toBe('M0 20 L100 0')
  })

  it('marks the last real sample', () => {
    expect(sparkGeometry([1, 2, null], 100, 20, 0).last).toEqual({ x: 50, y: 0 })
  })
})

describe('sparkFilled', () => {
  it('goes from edge to edge, and closes the area of each run on the lower edge', () => {
    expect(sparkFilled([0, 10], 100, 20, 2)).toEqual({ runs: [{ line: 'M0 18 L100 2', area: 'M0 18 L100 2 L100 20 L0 20 Z' }], dots: [] })
  })

  it('keeps a gap a gap, in the area too, and a lone sample a dot', () => {
    const { runs, dots } = sparkFilled([1, 2, null, 3, 4, undefined, 5], 120, 20, 0)
    expect(runs.map((r) => r.area)).toEqual([expect.stringMatching(/^M0 .* L20 20 L0 20 Z$/), expect.stringMatching(/^M60 .* L80 20 L60 20 Z$/)])
    expect(dots).toEqual([{ x: 120, y: 0 }])
  })

  it('keeps a lone sample at the edge whole', () => {
    expect(sparkFilled([5, null, 1, null, 5], 100, 20, 2).dots.map((d) => d.x)).toEqual([2, 50, 98])
  })

  it('draws nothing for a series with no value, or before it has a width', () => {
    expect(sparkFilled([null, null], 100, 20, 2)).toEqual({ runs: [], dots: [] })
    expect(sparkFilled([1, 2], 0, 20, 2)).toEqual({ runs: [], dots: [] })
  })
})
