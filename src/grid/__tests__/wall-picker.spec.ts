/**
 * The picker is the first thing the Wall shows: Favourites stays at 0 with a
 * hint (that is how the operator learns the shortlist exists), "My grids" shows
 * with no grid so New grid has a home, a session that cannot save has no New
 * grid row, and there is no "All" entry.
 */
import { describe, expect, it } from 'vitest'
import { buildWallGrids } from '../wall-grids.js'
import { NEW_GRID_VALUE, wallPickerGroups, type WallPickerLabels } from '../wall-picker.js'

const LABELS: WallPickerLabels = {
  favourites: 'Favourites',
  favouritesHint: 'Star a camera to add it',
  motion: 'Motion',
  locations: 'Locations',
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
  it('lists Favourites at 0 with a hint, then Motion, locations and My grids — no All', () => {
    const groups = wallPickerGroups(set, LABELS, true)
    expect(groups.map((g) => g.id)).toEqual(['smart', 'locations', 'mine'])
    const fav = groups[0]?.options[0]
    expect(fav?.count).toBe(0)
    expect(fav?.detail).toBe('Star a camera to add it')
    expect(groups[2]?.options.map((o) => o.value)).toEqual([NEW_GRID_VALUE])
    expect(groups.flatMap((g) => g.options.map((o) => o.value))).not.toContain('all')
  })

  it('has no New grid row for a session that cannot save', () => {
    expect(wallPickerGroups(set, LABELS, false).map((g) => g.id)).toEqual(['smart', 'locations'])
  })
})
