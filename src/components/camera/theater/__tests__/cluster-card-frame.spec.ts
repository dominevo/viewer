/**
 * The selected clip wears ONE frame (#443).
 *
 * In clips mode the card's own border and its single thumbnail's border both
 * turned to the accent on selection — two concentric squares. The thumbnail is
 * already the tilted pill (`ClusterPill`, -2deg at index 0), so it alone is the
 * frame; the card keeps its neutral border. The event gallery (paging) keeps
 * its two levels: the card says which group, the thumbnail which member.
 */
import { describe, expect, it } from 'vitest'

import { clusterCardFrame, clusterPillBorder, clusterPillRotation } from '../cluster-card-frame.js'

describe('clips mode: one tilted frame around the selected clip', () => {
  it('a selected clip lights the pill only', () => {
    expect(clusterCardFrame({ paging: false, selected: true, playing: false, active: true })).toEqual({
      card: false,
      pill: true,
    })
  })

  it('a playing clip lights the pill only', () => {
    expect(clusterCardFrame({ paging: false, selected: false, playing: true, active: true })).toEqual({
      card: false,
      pill: true,
    })
  })

  it('an idle clip lights nothing', () => {
    expect(clusterCardFrame({ paging: false, selected: false, playing: false, active: true })).toEqual({
      card: false,
      pill: false,
    })
  })
})

describe('the event gallery keeps its two levels', () => {
  it('card for the group, pill for the tapped member', () => {
    expect(clusterCardFrame({ paging: true, selected: true, playing: false, active: false })).toEqual({
      card: true,
      pill: false,
    })
    expect(clusterCardFrame({ paging: true, selected: false, playing: false, active: true })).toEqual({
      card: false,
      pill: true,
    })
  })
})

describe('the pill look: tilt and border', () => {
  it('tilts -2 / 0 / +2 degrees by position on the camera timeline and not at all when flat', () => {
    expect([0, 1, 2, 3].map((i) => clusterPillRotation(i, false))).toEqual(['-2deg', '0deg', '2deg', '-2deg'])
    expect([0, 1, 2, 3].map((i) => clusterPillRotation(i, true))).toEqual(['0deg', '0deg', '0deg', '0deg'])
  })

  it('wears the kind colour, a neutral line when flat, and the accent when framed either way', () => {
    expect(clusterPillBorder({ framed: false, flat: false })).toBe('kind')
    expect(clusterPillBorder({ framed: false, flat: true })).toBe('neutral')
    expect(clusterPillBorder({ framed: true, flat: false })).toBe('accent')
    expect(clusterPillBorder({ framed: true, flat: true })).toBe('accent')
  })
})
