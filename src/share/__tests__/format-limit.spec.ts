import { describe, expect, it } from 'vitest'

import { formatLimit } from '../format-limit.js'

describe('formatLimit', () => {
  it('reads decimal units: a 20,000,000-byte limit is 20 MB', () => {
    expect(formatLimit(20_000_000)).toBe('20 MB')
    expect(formatLimit(1_500_000)).toBe('1.5 MB')
    expect(formatLimit(2_000_000_000)).toBe('2 GB')
    expect(formatLimit(512)).toBe('512 B')
  })
  it('has no number for an unknown or empty limit', () => {
    expect(formatLimit(null)).toBe('—')
    expect(formatLimit(0)).toBe('—')
  })
})
