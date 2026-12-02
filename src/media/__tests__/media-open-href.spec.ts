import { describe, expect, it } from 'vitest'
import { openHref } from '../media-routes.js'

describe('openHref', () => {
  it('opens an episode on its series season, never the player', () => {
    expect(openHref({ id: 'e1', kind: 'episode', seriesId: 's1', seasonNumber: 3 })).toBe('/media/series/s1?season=3')
  })
  it('opens a series and leaves a movie to its route', () => {
    expect(openHref({ id: 's1', kind: 'series' })).toBe('/media/series/s1')
    expect(openHref({ id: 'm1', kind: 'movie' })).toBe('/media/play/m1')
  })
})
