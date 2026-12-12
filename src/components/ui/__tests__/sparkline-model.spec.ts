import { describe, expect, it } from 'vitest'
import { sparkGeometry } from '../sparkline-model.js'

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
