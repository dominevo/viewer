/**
 * The Wall's memory of its last grid and the view settings of a derived grid.
 * A derived grid is keyed `auto:<key>` in the device-local view store, and it
 * never enters the persisted grid list.
 */
import { describe, expect, it } from 'vitest'
import { derivedGridLocalId } from '../../grid/wall-grids.js'
import { parseGrids } from '../grid-store.js'
import {
  parseGridLocal,
  resetGridLocalEntry,
  updateGridLocalEntry,
  withGridLayout,
} from '../grid-local-store.js'
import { parseWallLastGrid, WALL_LAST_GRID_STORAGE_KEY } from '../wall-last-grid-store.js'
import { STORAGE_KEY_LEVELS } from '../storage-levels.js'

describe('parseWallLastGrid', () => {
  it('reads a key, and treats anything unusable as nothing remembered', () => {
    expect(parseWallLastGrid('a:zone-1')).toBe('a:zone-1')
    expect(parseWallLastGrid(null)).toBeNull()
    expect(parseWallLastGrid('   ')).toBeNull()
    expect(parseWallLastGrid('x'.repeat(201))).toBeNull()
  })
})

describe('a derived grid view', () => {
  it('stores its layout under auto:<key>, leaving the saved-grid list untouched', () => {
    const doc = updateGridLocalEntry(resetGridLocalEntry(), derivedGridLocalId('motion'), (e) => withGridLayout(e, 3))
    expect(doc.byId['auto:motion']?.layout).toBe(3)
    expect(parseGridLocal(JSON.stringify(doc)).byId['auto:motion']?.layout).toBe(3)
    expect(parseGrids(null)).toEqual([])
  })
})

describe('storage level', () => {
  it('declares the last-grid key as a per-hub device value', () => {
    const entry = STORAGE_KEY_LEVELS.find((e) => e.key === WALL_LAST_GRID_STORAGE_KEY)
    expect(entry?.match).toBe('per-hub')
    expect(entry?.level).toBe('device')
  })
})
