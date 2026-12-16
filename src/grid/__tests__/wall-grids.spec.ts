/**
 * The Wall's picker is derived, and each derivation has a way to be wrong:
 *  - an area read that has not answered must not read as "no zones";
 *  - only area PARENTS with enough cameras are offered, never a leaf room;
 *  - a last-used key that vanished (removed zone, deleted grid) must fall
 *    through to the default, not open an empty wall;
 *  - Motion is capped at the live budget and ordered by recency.
 */
import { describe, expect, it } from 'vitest'
import type { AreaView } from '../../components/cameras/camera-areas.js'
import type { Grid } from '../../store/grid-store.js'
import {
  areaGridKey,
  buildWallGrids,
  derivedGridLocalId,
  findWallGrid,
  ownGridIdOf,
  ownGridKey,
  resolveWallSelection,
  type WallGridsInput,
} from '../wall-grids.js'

function area(id: string, parentId: string | null, name = id, order: number | null = null): AreaView {
  return { id, name, parentId, icon: null, order }
}

const CAMERAS = [
  { id: 1, areaId: 'room-a' },
  { id: 2, areaId: 'room-b' },
  { id: 3, areaId: 'room-c' },
  { id: 4, areaId: null },
]
const AREAS = [area('zone', null, 'Day zone'), area('room-a', 'zone'), area('room-b', 'zone'), area('room-c', null)]

function input(patch: Partial<WallGridsInput> = {}): WallGridsInput {
  return {
    cameras: CAMERAS,
    areas: AREAS,
    favouriteIds: new Set<number>(),
    motionRecency: new Map<number, number>(),
    motionCount: 2,
    ownGrids: [],
    ...patch,
  }
}

const OWN: Grid = { id: 'g1', name: 'Garage', serverId: 's', cameraIds: [3, 4] }

describe('buildWallGrids', () => {
  it('orders Favourites, Motion, locations, then own grids', () => {
    const set = buildWallGrids(
      input({ favouriteIds: new Set([2]), motionRecency: new Map([[1, 10]]), ownGrids: [OWN] }),
    )
    expect(set.entries.map((e) => e.key)).toEqual(['fav', 'motion', 'a:zone', 'g:g1'])
    // Favourites stays listed at 0; Motion is absent when nothing ever moved.
    expect(buildWallGrids(input()).entries.map((e) => e.key)).toEqual(['fav', 'a:zone'])
    expect(findWallGrid(buildWallGrids(input()), 'fav')?.cameraIds).toEqual([])
  })

  it('offers only area parents holding at least two cameras', () => {
    const set = buildWallGrids(input())
    const zone = findWallGrid(set, areaGridKey('zone'))
    expect(zone?.cameraIds).toEqual([1, 2])
    expect(findWallGrid(set, areaGridKey('room-a'))).toBeNull()
    const thin = buildWallGrids(input({ cameras: [{ id: 1, areaId: 'room-a' }] }))
    expect(findWallGrid(thin, areaGridKey('zone'))).toBeNull()
  })

  it('unanswered areas are not an empty tree', () => {
    const pending = buildWallGrids(input({ areas: undefined }))
    expect(pending.areasKnown).toBe(false)
    const answered = buildWallGrids(input({ areas: [] }))
    expect(answered.areasKnown).toBe(true)
    expect(pending.entries.map((e) => e.key)).toEqual(answered.entries.map((e) => e.key))
  })

  it('Motion is the most recent cameras, capped at the budget', () => {
    const set = buildWallGrids(
      input({ motionRecency: new Map([[1, 5], [2, 50], [3, 20]]), motionCount: 2 }),
    )
    expect(findWallGrid(set, 'motion')?.cameraIds).toEqual([2, 3])
  })

  it('carries the saved grid of an own entry', () => {
    const own = findWallGrid(buildWallGrids(input({ ownGrids: [OWN] })), ownGridKey('g1'))
    expect(own?.grid).toBe(OWN)
    expect(ownGridIdOf('g:g1')).toBe('g1')
    expect(ownGridIdOf('motion')).toBeNull()
    expect(derivedGridLocalId('a:zone')).toBe('auto:a:zone')
  })
})

describe('resolveWallSelection', () => {
  it('opens the last grid used when it still exists', () => {
    const set = buildWallGrids(input({ ownGrids: [OWN] }))
    expect(resolveWallSelection(set, 'g:g1')).toBe('g:g1')
  })

  it('first open: Favourites, then Motion, then the first own grid', () => {
    const fav = buildWallGrids(input({ favouriteIds: new Set([1]), motionRecency: new Map([[1, 1]]) }))
    expect(resolveWallSelection(fav, null)).toBe('fav')
    const motion = buildWallGrids(input({ motionRecency: new Map([[1, 1]]) }))
    expect(resolveWallSelection(motion, null)).toBe('motion')
    expect(resolveWallSelection(buildWallGrids(input({ ownGrids: [OWN] })), null)).toBe('g:g1')
  })

  it('an empty Favourites is listed but never the default', () => {
    expect(resolveWallSelection(buildWallGrids(input()), 'fav')).toBe('fav')
    expect(resolveWallSelection(buildWallGrids(input()), null)).not.toBe('fav')
  })

  it('a removed zone or deleted grid falls through to the default', () => {
    const set = buildWallGrids(input())
    expect(resolveWallSelection(set, 'a:gone')).toBeNull()
    expect(resolveWallSelection(set, 'g:gone')).toBeNull()
  })

  it('is null with nothing to show', () => {
    expect(resolveWallSelection(buildWallGrids(input({ cameras: [] })), null)).toBeNull()
  })

  it('falls back to an own grid when there are no cameras for a smart one', () => {
    expect(resolveWallSelection(buildWallGrids(input({ cameras: [], ownGrids: [OWN] })), null)).toBe('g:g1')
  })
})
