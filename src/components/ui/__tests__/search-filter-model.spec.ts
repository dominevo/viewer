import { describe, expect, it } from 'vitest'
import { matchesQuery, toggleChip } from '../search-filter-model.js'

describe('toggleChip', () => {
  it('multi toggles each chip', () => {
    expect(toggleChip([], 'a', 'multi')).toEqual(['a'])
    expect(toggleChip(['a'], 'b', 'multi')).toEqual(['a', 'b'])
    expect(toggleChip(['a', 'b'], 'a', 'multi')).toEqual(['b'])
  })

  it('single replaces, and a second press clears', () => {
    expect(toggleChip(['a'], 'b', 'single')).toEqual(['b'])
    expect(toggleChip(['b'], 'b', 'single')).toEqual([])
  })
})

describe('matchesQuery', () => {
  it('ignores case, accents and surrounding spaces; empty matches all', () => {
    expect(matchesQuery('Caffè Latte', ' CAFFE ')).toBe(true)
    expect(matchesQuery('node-1', '')).toBe(true)
    expect(matchesQuery('node-1', 'node-2')).toBe(false)
  })
})
