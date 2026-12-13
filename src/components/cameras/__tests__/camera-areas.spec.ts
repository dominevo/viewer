/**
 * The Cameras filter on the hub's area tree (planning#1195). The fixture has
 * the prod shape: no camera carries `location`, `areaId` is set, rooms sit
 * under areas, one camera sits directly on a parent area, some have no area.
 */
import { describe, expect, it } from 'vitest'

import {
  NO_AREA_BUCKET,
  areaBucket,
  buildAreaFacet,
  camerasInAreaBucket,
  type AreaView,
} from '../camera-areas.js'
import { camerasInBucket, resolveBucket, type LocatableCamera } from '../camera-locations.js'
import { locationFacetGroups } from '../location-facet.js'
import { parseCameraAreas } from '../../../data/use-camera-areas.js'

const area = (id: string, name: string, parentId: string | null = null, extra: Partial<AreaView> = {}): AreaView => ({
  id, name, parentId, icon: null, order: null, ...extra,
})
const ids = (cams: readonly LocatableCamera[]) => cams.map((c) => c.id)

const AREAS: readonly AreaView[] = [
  area('p_out', 'Outdoor', null, { order: 1 }),
  area('r_garden', 'Garden', 'p_out'),
  area('r_gate', 'Gate', 'p_out'),
  area('p_cellar', 'Cellar zone', null, { order: 2 }),
  area('r_cellar', 'Cellar', 'p_cellar'),
  area('p_day', 'Day zone', null, { order: 3 }),
  area('r_hall', 'Hall', 'p_day'),
  area('r_lounge', 'Lounge', 'p_day'),
  area('r_unused', 'Unused room', 'p_day'),
  area('t_yard', 'Yard'),
  area('t_garage', 'Garage'),
  area('t_empty', 'Empty lot'),
]
const CAMS: readonly LocatableCamera[] = [
  { id: 1, areaId: 'r_garden' },
  { id: 2, areaId: 'r_cellar' },
  { id: 3, areaId: 'p_cellar' },
  { id: 4, areaId: 'r_hall' },
  { id: 5, areaId: 'r_lounge' },
  { id: 6, areaId: 't_yard' },
  { id: 7, areaId: 't_garage' },
  { id: 8, areaId: null },
  { id: 9, areaId: 'gone_area' },
]

describe('the nested facet', () => {
  const facet = buildAreaFacet(CAMS, AREAS)
  const shape = facet?.options.map((o) => [o.label, o.children.map((c) => c.label)])

  it('a tree: each top-level area holding cameras with its sub-areas holding cameras nested, then the leaves', () => {
    expect(shape).toEqual([
      ['Outdoor', ['Garden']],
      ['Cellar zone', ['Cellar']],
      ['Day zone', ['Hall', 'Lounge']],
      ['Garage', []],
      ['Yard', []],
    ])
  })

  it('nests to any depth, depth-first, dropping a branch without cameras', () => {
    const deep = [area('a', 'A'), area('b', 'B', 'a'), area('c', 'C', 'b'), area('d', 'D', 'a')]
    const f = buildAreaFacet([{ areaId: 'c' }], deep)
    expect(f?.options.map((o) => [o.label, o.children.map((c) => [c.label, c.children.map((g) => g.label)])])).toEqual([
      ['A', [['B', ['C']]]],
    ])
  })

  it('offers No area only when a camera has none or an unknown one', () => {
    expect(facet?.hasNoArea).toBe(true)
    expect(buildAreaFacet([{ areaId: 'r_garden' }], AREAS)?.hasNoArea).toBe(false)
    expect(buildAreaFacet([{ areaId: 'gone_area' }], AREAS)).toEqual({ options: [], hasNoArea: true })
  })

  it('is null with no areas answered, so only Favourites and All remain', () => {
    expect(buildAreaFacet(CAMS, [])).toBeNull()
    expect(locationFacetGroups({ favouriteCount: 0, areas: null, labels: { all: 'All', favourites: 'F', noArea: 'N' } }).map((g) => g.id)).toEqual(['main'])
  })

  it('never reads a kind from an id prefix: a "room_" id with children is a zone', () => {
    const odd = [area('room_x', 'Odd', null), area('zone_y', 'Leafy', 'room_x')]
    expect(buildAreaFacet([{ areaId: 'zone_y' }], odd)?.options.map((o) => [o.label, o.children.map((c) => c.label)])).toEqual([['Odd', ['Leafy']]])
  })

  it('takes the area icon, falling back to the location icon by name', () => {
    const icons = new Map([['garden', 'sun' as const]])
    const withIcon = AREAS.map((a) => (a.id === 'r_gate' ? { ...a, icon: 'bed-double' as const } : a))
    const f = buildAreaFacet([{ areaId: 'r_gate' }, { areaId: 'r_garden' }], withIcon, icons)
    const opts = f?.options.flatMap((o) => [o, ...o.children])
    expect(opts?.find((o) => o.label === 'Gate')?.icon).toBe('bed-double')
    expect(opts?.find((o) => o.label === 'Garden')?.icon).toBe('sun')
  })

  it('survives a parentId cycle', () => {
    const cyc = [area('x', 'X', 'y'), area('y', 'Y', 'x')]
    expect(ids(camerasInAreaBucket([{ id: 1, areaId: 'y' }], areaBucket('x'), cyc))).toEqual([1])
    expect(buildAreaFacet([{ areaId: 'y' }], cyc)).toBeNull()
  })
})

describe('what a bucket selects', () => {
  const pick = (b: string | null) => ids(camerasInBucket(CAMS, b, new Set([2]), AREAS))

  it('a room selects its own cameras', () => {
    expect(pick(areaBucket('r_cellar'))).toEqual([2])
  })

  it('a parent selects its descendants and the camera sitting on itself', () => {
    expect(pick(areaBucket('p_cellar'))).toEqual([2, 3])
    expect(pick(areaBucket('p_day'))).toEqual([4, 5])
  })

  it('No area selects the cameras without an area or with an unknown one', () => {
    expect(pick(NO_AREA_BUCKET)).toEqual([8, 9])
  })

  it('a vanished area is All, as the chip says, not an empty list', () => {
    expect(pick(areaBucket('gone'))).toHaveLength(CAMS.length)
    expect(resolveBucket(areaBucket('gone'), AREAS)).toBeNull()
    expect(resolveBucket(areaBucket('r_cellar'), AREAS)).toBe(areaBucket('r_cellar'))
  })

  it('favourites and All are unchanged', () => {
    expect(pick('fav')).toEqual([2])
    expect(pick(null)).toHaveLength(CAMS.length)
  })

  it('a selection from before the filter read areas resolves to All, not to an empty list', () => {
    expect(pick('l:garden')).toHaveLength(CAMS.length)
    expect(pick('z:upstairs')).toHaveLength(CAMS.length)
  })
})

describe('parseCameraAreas', () => {
  it('keeps usable rows and skips bad ones', () => {
    const rows = parseCameraAreas([
      { id: 'room_1', name: ' Den ', parentId: 'zone_1', icon: 'bed-double', order: 2 },
      { id: '', name: 'No id' },
      { id: 'room_2', name: '  ' },
      null,
      { id: 'zone_1', name: 'Up', parentId: null },
    ])
    expect(rows.map((r) => [r.id, r.name, r.parentId, r.order])).toEqual([
      ['room_1', 'Den', 'zone_1', 2],
      ['zone_1', 'Up', null, null],
    ])
    expect(rows[0]?.icon).toBe('bed-double')
  })

  it('answers [] for a non-list', () => {
    expect(parseCameraAreas({})).toEqual([])
  })
})
