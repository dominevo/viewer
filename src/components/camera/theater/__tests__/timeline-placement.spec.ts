import { describe, it, expect } from 'vitest'
import { placeCards, placeUnmerged } from '../core/timeline-placement.js'
import { clusterByZoom, type ObjectEvent } from '../event-cluster.js'
import { epochToOffset } from '../../../../timeline/timeline-geometry.js'

const TOP_MS = new Date(2026, 5, 17, 12, 0, 0, 0).getTime()
const ZOOM = 2
const SIZE = 100
const GAP = 10
const GEOMETRY = { topMs: TOP_MS, zoomIndex: ZOOM, sizePx: SIZE, gapPx: GAP }

function event(id: string, secondsBeforeTop: number): ObjectEvent {
  return { id, deviceId: 1, className: 'person', timestamp: TOP_MS - secondsBeforeTop * 1000 }
}

describe('placeUnmerged', () => {
  // Entries 1 s apart land far inside one card's band at any zoom.
  const crowded = [event('a', 10), event('b', 11), event('c', 12), event('d', 13)]

  it('keeps one card per entry', () => {
    expect(placeUnmerged(crowded, GEOMETRY).map((c) => c.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('never lets two cards overlap, and keeps the order of time', () => {
    const cards = placeUnmerged(crowded, GEOMETRY)
    for (let i = 1; i < cards.length; i++) {
      const above = cards[i - 1]!
      const card = cards[i]!
      expect(card.topPx).toBeGreaterThanOrEqual(above.topPx + above.heightPx + GAP)
      expect(card.anchorMs).toBeLessThan(above.anchorMs)
    }
  })

  it('keeps the true time on a card that was pushed down', () => {
    const [, pushed] = placeUnmerged(crowded, GEOMETRY)
    expect(pushed!.topPx).toBeGreaterThan(epochToOffset(pushed!.anchorMs, TOP_MS, ZOOM))
    expect(pushed!.anchorMs).toBe(crowded[1]!.timestamp)
    expect(pushed!.startMs).toBe(pushed!.endMs)
  })

  it('leaves a card at its true offset when nothing is above it', () => {
    const far = [event('x', 10), event('y', 3 * 3600)]
    const cards = placeUnmerged(far, GEOMETRY)
    expect(cards[1]!.topPx).toBe(epochToOffset(far[1]!.timestamp, TOP_MS, ZOOM))
  })

  it('does not depend on the input order', () => {
    expect(placeUnmerged([...crowded].reverse(), GEOMETRY)).toEqual(placeUnmerged(crowded, GEOMETRY))
  })
})

describe('placeCards', () => {
  const crowded = [event('a', 10), event('b', 11), event('c', 12)]

  it('merge: true is exactly the camera clustering', () => {
    expect(placeCards(crowded, { ...GEOMETRY, merge: true })).toEqual(clusterByZoom(crowded, GEOMETRY))
  })

  it('merge: false gives a card per entry where the camera folds them into fewer', () => {
    expect(clusterByZoom(crowded, GEOMETRY).length).toBeLessThan(crowded.length)
    expect(placeCards(crowded, { ...GEOMETRY, merge: false })).toHaveLength(crowded.length)
  })
})
