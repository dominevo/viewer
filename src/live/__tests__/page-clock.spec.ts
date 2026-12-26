/** planning#1368 — the join of the page's clock to the app's, shared by `live:open` and `live:timeline`. */
import { describe, expect, it } from 'vitest'

import { answered, closerPageStart, heard, joinSlackMs, NO_PAGE_CLOCK, placed } from '../page-clock.js'

describe('page-clock', () => {
  it('a report the app read late is placed by the one it read on time', () => {
    // The page started at 1000. The first report waited 400 ms, the second 5.
    const clock = heard(heard(NO_PAGE_CLOCK, 1_700, 300), 1_505, 500)
    expect(placed(clock, 300)).toBe(1_305)
    expect(closerPageStart(null, 1_700, 300)).toBe(1_400)
    expect(closerPageStart(1_005, 1_700, 300)).toBe(1_005)
  })

  it('nothing heard is no time, not zero', () => {
    expect(placed(NO_PAGE_CLOCK, 300)).toBeNull()
    expect(joinSlackMs(NO_PAGE_CLOCK)).toBeNull()
    expect(joinSlackMs(heard(NO_PAGE_CLOCK, 10, 5))).toBeNull()
  })

  it('an answer says how wrong the join can be', () => {
    // Asked at 1200, taken at page 210, read at 1230: the page started between 990 and 1020.
    const clock = heard(answered(NO_PAGE_CLOCK, 1_200, 210), 1_230, 210)
    expect(joinSlackMs(clock)).toBe(30)
    expect(placed(clock, 210)).toBe(1_230)
  })

  it('a clock stepped between two messages places nothing', () => {
    const clock = heard(answered(NO_PAGE_CLOCK, 50_000, 210), 1_230, 210)
    expect(placed(clock, 210)).toBeNull()
  })

  it('whole-millisecond clocks that disagree by a grain still join', () => {
    const clock = heard(answered(NO_PAGE_CLOCK, 1_201, 210), 1_200, 210)
    expect(placed(clock, 210)).toBe(1_200)
    expect(joinSlackMs(clock)).toBe(0)
  })
})
