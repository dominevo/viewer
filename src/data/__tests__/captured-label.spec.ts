import { describe, it, expect } from 'vitest'
import { capturedLabel } from '../captured-label.js'

/** Echo the key + its interpolation so a test asserts on the KEY, never on a
 *  translated literal that a locale edit would break. */
const t = (key: string, opts?: Record<string, unknown>): string =>
  opts === undefined ? key : `${key}(${JSON.stringify(opts)})`

describe('capturedLabel — on capturedAt, never createdAt', () => {
  const now = 1_000_000_000_000

  it('reads under a minute as "now"', () => {
    expect(capturedLabel(now - 30_000, now, t)).toBe('v2.artifacts.time.now')
  })

  it('reads minutes, hours and days', () => {
    expect(capturedLabel(now - 5 * 60_000, now, t)).toBe('v2.artifacts.time.minutesAgo({"count":5})')
    expect(capturedLabel(now - 3 * 3_600_000, now, t)).toBe('v2.artifacts.time.hoursAgo({"count":3})')
    expect(capturedLabel(now - 2 * 86_400_000, now, t)).toBe('v2.artifacts.time.daysAgo({"count":2})')
  })

  it('becomes a date past a week, where "9d ago" stops meaning anything', () => {
    const label = capturedLabel(now - 30 * 86_400_000, now, t)
    expect(label.startsWith('v2.artifacts.time.')).toBe(false)
  })

  it('never renders a negative age from a skewed clock', () => {
    expect(capturedLabel(now + 60_000, now, t)).toBe('v2.artifacts.time.now')
  })
})
