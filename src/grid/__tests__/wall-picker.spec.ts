/**
 * The picker is the first thing the Wall shows: Favourites stays at 0 with a
 * hint (that is how the operator learns the shortlist exists), "My grids" shows
 * with no grid so New grid has a home, and a session that cannot save has no
 * New grid row. The live budget steps 6 / 9 / 12 with the window.
 */
import { describe, expect, it } from 'vitest'
import { buildWallGrids } from '../wall-grids.js'
import { NEW_GRID_VALUE, wallPickerGroups, type WallPickerLabels } from '../wall-picker.js'
import { wallLiveBudget } from '../wall-stream-budget.js'

const LABELS: WallPickerLabels = {
  favourites: 'Favourites',
  favouritesHint: 'Star a camera to add it',
  motion: 'Motion',
  all: 'All',
  locations: 'Locations',
  everything: 'Everything',
  myGrids: 'My grids',
  newGrid: 'New grid',
}

const set = buildWallGrids({
  cameras: [{ id: 1, areaId: 'a' }, { id: 2, areaId: 'b' }],
  areas: [
    { id: 'z', name: 'Zone', parentId: null, icon: null, order: null },
    { id: 'a', name: 'A', parentId: 'z', icon: null, order: null },
    { id: 'b', name: 'B', parentId: 'z', icon: null, order: null },
  ],
  favouriteIds: new Set<number>(),
  motionRecency: new Map([[1, 9]]),
  motionCount: 6,
  ownGrids: [],
})

describe('wallPickerGroups', () => {
  it('lists Favourites at 0 with a hint, then Motion, locations, All and My grids', () => {
    const groups = wallPickerGroups(set, LABELS, true)
    expect(groups.map((g) => g.id)).toEqual(['smart', 'locations', 'all', 'mine'])
    const fav = groups[0]?.options[0]
    expect(fav?.count).toBe(0)
    expect(fav?.detail).toBe('Star a camera to add it')
    expect(groups[3]?.options.map((o) => o.value)).toEqual([NEW_GRID_VALUE])
  })

  it('has no New grid row for a session that cannot save', () => {
    expect(wallPickerGroups(set, LABELS, false).map((g) => g.id)).toEqual(['smart', 'locations', 'all'])
  })
})

describe('wallLiveBudget', () => {
  it('is 6 on a phone, 9 on a tablet, 12 on a desktop', () => {
    expect([390, 599].map(wallLiveBudget)).toEqual([6, 6])
    expect([600, 1023].map(wallLiveBudget)).toEqual([9, 9])
    expect([1024, 1440].map(wallLiveBudget)).toEqual([12, 12])
  })
})
