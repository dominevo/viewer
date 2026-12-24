import { describe, expect, it } from 'vitest'
import { shouldShip } from '../../lib/logger.js'
import { DELIVERY_LOG_SCOPE } from '../delivery-log.js'
import { countOutcome, EMPTY_TALLY, lineDue, parseTally } from '../delivery-tally.js'

const MIN = 60_000
const NOW = 1_800_000_000_000

describe('the delivery tally', () => {
  it('counts how the reports ended', () => {
    const tally = [
      { kind: 'no-hub' } as const,
      { kind: 'failed', reason: 'unreachable', retry: true } as const,
      { kind: 'refused', reason: 'too-soon' } as const,
      { kind: 'split', dropped: 1 } as const,
      { kind: 'gated', reason: 'paused' } as const,
      { kind: 'sent', left: 0, carried: 4, longestWaitMs: 90 * MIN } as const,
    ].reduce(countOutcome, EMPTY_TALLY)
    expect(tally).toMatchObject({ noHub: 1, failed: 1, refused: 2, dropped: 1, sent: 1, sentFixes: 4, longestWaitMs: 90 * MIN, lastFailure: 'invalid' })
  })
  it('one line an hour while all is well, one in five minutes after trouble', () => {
    const quiet = { ...EMPTY_TALLY, sent: 3, lineAt: NOW }
    expect(lineDue(quiet, NOW + 59 * MIN)).toBe(false)
    expect(lineDue(quiet, NOW + 60 * MIN)).toBe(true)
    expect(lineDue({ ...quiet, noHub: 1 }, NOW + 4 * MIN)).toBe(false)
    expect(lineDue({ ...quiet, noHub: 1 }, NOW + 5 * MIN)).toBe(true)
  })
  it('reads back what it wrote', () => {
    const tally = { ...EMPTY_TALLY, fixes: 2, lastFailure: 'unreachable', lineAt: NOW }
    expect(parseTally(JSON.parse(JSON.stringify(tally)))).toEqual(tally)
    expect(parseTally(null)).toEqual(EMPTY_TALLY)
  })
  it('its line reaches the hub with debug mode off', () => {
    expect(shouldShip('info', DELIVERY_LOG_SCOPE, false)).toBe(true)
  })
})
