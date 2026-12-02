import { describe, expect, it } from 'vitest'
import { activeMediaSection, itemHref, openHref, playHref } from '../media-routes.js'

describe('openHref', () => {
  it('opens an episode on its series season, never the player', () => {
    expect(openHref({ id: 'e1', kind: 'episode', seriesId: 's1', seasonNumber: 3 })).toBe('/media/series/s1?season=3')
  })
  it('opens a series on its page and a movie on its detail page', () => {
    expect(openHref({ id: 's1', kind: 'series' })).toBe('/media/series/s1')
    expect(openHref({ id: 'm1', kind: 'movie' })).toBe('/media/movie/m1')
  })
  it('the grid route (itemHref) opens a movie on its page; play stays the player', () => {
    expect(itemHref({ id: 'm1', kind: 'movie' })).toBe('/media/movie/m1')
    expect(playHref('m1')).toBe('/media/play/m1')
  })
  it('keeps the Movies section active on a movie page', () => {
    expect(activeMediaSection('/media/movie/m1')).toBe('movies')
  })
})
