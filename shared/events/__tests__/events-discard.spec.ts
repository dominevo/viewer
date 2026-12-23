import { describe, it, expect } from 'vitest'
import { parseDiscard, isUnconfirmed, discardReasonKey, discardNumbers } from '../events-discard'

const BASE = { reason: 'scored-below-threshold', notified: false, collapsedCount: 1 }

describe('parseDiscard', () => {
  it('reads nothing from a confirmed row', () => {
    expect(parseDiscard({ trackId: 't' })).toBeUndefined()
    expect(parseDiscard({ discard: 'yes' })).toBeUndefined()
    expect(parseDiscard(null)).toBeUndefined()
  })

  it('rejects a malformed verdict rather than half-filling it', () => {
    expect(parseDiscard({ discard: { ...BASE, reason: '' } })).toBeUndefined()
    expect(parseDiscard({ discard: { ...BASE, notified: 'no' } })).toBeUndefined()
  })

  it('keeps the numbers that exist and never invents the ones that do not', () => {
    const only = parseDiscard({ discard: { ...BASE, bestScore: 0.52 } })
    expect(only).toEqual({ ...BASE, bestScore: 0.52 })
    expect(only).not.toHaveProperty('appliedMinConfidence')
    expect(parseDiscard({ discard: { ...BASE, bestScore: 52 } })).not.toHaveProperty('bestScore')
  })

  it('floors a bad collapsedCount to one and drops an unknown label', () => {
    expect(parseDiscard({ discard: { ...BASE, collapsedCount: 0 } })?.collapsedCount).toBe(1)
    expect(parseDiscard({ discard: { ...BASE, collapsedCount: 7 } })?.collapsedCount).toBe(7)
    expect(parseDiscard({ discard: { ...BASE, label: 'maybe' } })).not.toHaveProperty('label')
    expect(parseDiscard({ discard: { ...BASE, label: 'was-real' } })?.label).toBe('was-real')
  })
})

describe('reasons and numbers', () => {
  it('maps the two known codes and gives any other code the neutral wording', () => {
    expect(discardReasonKey('scored-below-threshold')).toBe('v2.discard.reason.scoredBelowThreshold')
    expect(discardReasonKey('below-detector-floor')).toBe('v2.discard.reason.belowDetectorFloor')
    expect(discardReasonKey('some-future-code')).toBe('v2.discard.reason.unknown')
  })

  it('reports whole percents, only for the numbers present', () => {
    expect(discardNumbers({ ...BASE, bestScore: 0.524, appliedMinConfidence: 0.6 })).toEqual({ score: 52, bar: 60 })
    expect(discardNumbers({ ...BASE, appliedMinConfidence: 0.6 })).toEqual({ bar: 60 })
    expect(discardNumbers(BASE)).toEqual({})
  })

  it('isUnconfirmed is true exactly when a verdict is present', () => {
    expect(isUnconfirmed({ discard: BASE })).toBe(true)
    expect(isUnconfirmed({})).toBe(false)
  })
})
