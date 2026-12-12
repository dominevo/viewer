import { describe, expect, it } from 'vitest'
import { MISSING_STAT, statParts, statSpoken, trendLook } from '../stat-model.js'

describe('statParts', () => {
  it('a missing value is the dash, never 0, and carries no unit', () => {
    for (const v of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, '', '  ']) {
      expect(statParts(v, '%')).toEqual({ text: MISSING_STAT, unit: null, missing: true })
    }
  })

  it('a real zero is shown as 0 with its unit', () => {
    expect(statParts(0, '%')).toEqual({ text: '0', unit: '%', missing: false })
  })

  it('formats decimals and speaks the value with its unit', () => {
    expect(statParts(3, 'GB', { decimals: 1 }).text).toBe('3.0')
    expect(statSpoken(42, '%')).toBe('42 %')
    expect(statSpoken(null, '%')).toBe(MISSING_STAT)
  })
})

describe('trendLook', () => {
  it('has no trend for an unknown delta', () => {
    expect(trendLook(undefined)).toBeNull()
    expect(trendLook({ delta: null })).toBeNull()
  })

  it('reads direction and whether it is good news', () => {
    expect(trendLook({ delta: 3, goodWhen: 'down' })).toEqual({ direction: 'up', tone: 'bad', text: '+3' })
    expect(trendLook({ delta: -2, goodWhen: 'down' })).toMatchObject({ direction: 'down', tone: 'good' })
    expect(trendLook({ delta: 0, goodWhen: 'up' })).toMatchObject({ direction: 'flat', tone: 'neutral' })
    expect(trendLook({ delta: 1 })).toMatchObject({ tone: 'neutral' })
  })
})
