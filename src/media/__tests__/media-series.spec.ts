import { describe, expect, it } from 'vitest'
import { openingSeason, parseSeasonParam } from '../media-series.js'

const seasons = [
  { seasonNumber: 1, episodeCount: 2, watchedCount: 2 },
  { seasonNumber: 2, episodeCount: 2, watchedCount: 0 },
  { seasonNumber: 3, episodeCount: 2, watchedCount: 0 },
]

describe('parseSeasonParam', () => {
  it('reads a whole number and refuses the rest', () => {
    expect(parseSeasonParam('3')).toBe(3)
    expect(parseSeasonParam('0')).toBe(0)
    expect(parseSeasonParam(undefined)).toBeNull()
    expect(parseSeasonParam('x')).toBeNull()
    expect(parseSeasonParam('-1')).toBeNull()
    expect(parseSeasonParam('2.5')).toBeNull()
  })
})

describe('openingSeason', () => {
  it('the requested season wins over the resuming episode', () => {
    expect(openingSeason(seasons, 3, { seasonNumber: 2 })).toBe(3)
  })
  it('an unknown request falls back to the resuming episode, then the usual choice', () => {
    expect(openingSeason(seasons, 9, { seasonNumber: 2 })).toBe(2)
    expect(openingSeason(seasons, null, null)).toBe(2)
  })
})
