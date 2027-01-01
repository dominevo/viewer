import { describe, expect, it } from 'vitest'
import { comparisonLine, measurePlayer } from '../measure'

describe('the numbers of one player', () => {
  it('counts the first picture from the start, and only the first', () => {
    const measure = measurePlayer('native', 1000)
    expect(measure.numbers().firstPictureMs).toBeNull()
    measure.firstPicture(1182)
    measure.firstPicture(5000)
    expect(measure.numbers().firstPictureMs).toBe(182)
  })

  it('says the usual and the worst delay of the bridge', () => {
    const measure = measurePlayer('page', 0)
    // 100 events, each `at` ms on its way; the clock of the sender is never ahead by more than a rounding.
    for (let at = 1; at <= 100; at += 1) measure.bridge(10_000, 10_000 + at)
    measure.bridge(10_000, 9_999)
    const numbers = measure.numbers()
    expect(numbers.bridgeSamples).toBe(101)
    expect(numbers.bridgeMedianMs).toBe(50)
    expect(numbers.bridgeWorstMs).toBe(95)
  })

  it('takes no delay that is no number, and keeps a bounded count', () => {
    const measure = measurePlayer('page', 0)
    measure.bridge(Number.NaN, 5)
    for (let at = 0; at < 5000; at += 1) measure.bridge(0, 4)
    expect(measure.numbers().bridgeSamples).toBe(2000)
    expect(measure.numbers().bridgeMedianMs).toBe(4)
  })

  it('keeps the memory before and the most it saw', () => {
    const measure = measurePlayer('native', 0)
    expect(measure.numbers().memoryBeforeMb).toBeNull()
    for (const megabytes of [41.2, 44, 43.1, Number.NaN]) measure.memory(megabytes)
    expect(measure.numbers()).toMatchObject({ memoryBeforeMb: 41.2, memoryPeakMb: 44 })
  })
})

describe('the line of a comparison', () => {
  it('says both players in one line, and what was not measured as none', () => {
    const native = measurePlayer('native', 0)
    native.firstPicture(182)
    native.bridge(100, 103)
    native.memory(41.24)
    native.memory(44)
    const page = measurePlayer('page', 0)
    expect(comparisonLine([native.numbers(), page.numbers()])).toBe(
      'live-picture compare | native first=182ms bridge=3/3ms(1) memory=41.2>44.0MB | page first=none bridge=none memory=none',
    )
  })
})
