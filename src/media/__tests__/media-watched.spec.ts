import { describe, expect, it, vi } from 'vitest'
import type { MediaContinueEntry, MediaItemSummary } from '../media-model.js'
import { dedupeContinue, episodeThumbPath, markSeason, watchActions } from '../media-watched.js'

const entry = (id: string, seriesId: string | null, updatedAt: number): MediaContinueEntry => ({
  item: {
    id,
    kind: seriesId === null ? 'movie' : 'episode',
    title: id,
    year: null,
    seriesId,
    seasonNumber: 1,
    episodeNumber: 1,
    posterPath: null,
    addedAt: 0,
    durationMs: 1000,
    playable: true,
    progress: null,
  },
  progress: { itemId: id, positionMs: 1, durationMs: 1000, updatedAt, watched: false },
})

describe('dedupeContinue', () => {
  it('keeps the latest episode of a series and every movie, newest first', () => {
    const out = dedupeContinue([entry('e1', 's', 10), entry('m1', null, 20), entry('e2', 's', 30), entry('m2', null, 5)])
    expect(out.map((e) => e.item.id)).toEqual(['e2', 'm1', 'm2'])
  })
  it('honours the limit', () => {
    expect(dedupeContinue([entry('a', 'x', 1), entry('b', 'y', 2)], 1).map((e) => e.item.id)).toEqual(['b'])
  })
})

describe('watchActions', () => {
  it('offers the meaningful mark', () => {
    expect(watchActions(0, 5)).toEqual(['watched'])
    expect(watchActions(5, 5)).toEqual(['unwatched'])
    expect(watchActions(2, 5)).toEqual(['watched', 'unwatched'])
    expect(watchActions(0, 0)).toEqual([])
  })
})

describe('markSeason', () => {
  const ep = (id: string, watched: boolean): Pick<MediaItemSummary, 'id' | 'progress'> => ({
    id,
    progress: watched ? { itemId: id, positionMs: 0, durationMs: 1, updatedAt: 1, watched: true } : null,
  })
  it('marks only episodes not already in the target state, in batches', async () => {
    const mark = vi.fn(async (_id: string) => ({}))
    const failed = await markSeason([ep('a', false), ep('b', true), ep('c', false), ep('d', false)], true, mark, 2)
    expect(mark.mock.calls.map((c) => c[0])).toEqual(['a', 'c', 'd'])
    expect(failed).toBe(0)
  })
  it('counts the marks the hub did not answer', async () => {
    const mark = vi.fn(async (id: string) => (id === 'a' ? null : {}))
    expect(await markSeason([ep('a', false), ep('b', false)], true, mark)).toBe(1)
  })
})

describe('episodeThumbPath', () => {
  it('prefers the still, then series fanart, then series poster', () => {
    const series = { posterPath: 'p', fanartPath: 'f' }
    expect(episodeThumbPath({ posterPath: 's' }, series)).toBe('s')
    expect(episodeThumbPath({ posterPath: null }, series)).toBe('f')
    expect(episodeThumbPath({ posterPath: null }, { posterPath: 'p', fanartPath: null })).toBe('p')
    expect(episodeThumbPath({ posterPath: null }, undefined)).toBeNull()
  })
})
