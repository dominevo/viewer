/**
 * The Cameras filter on the hub's area tree (planning#1195). The fixture has
 * the live shape: `location` null on every camera, `areaId` set, rooms under
 * zones, and a camera sitting directly on a zone.
 */
import { describe, expect, it } from 'vitest'

import {
  areaBucket,
  buildAreaFacet,
  camerasInAreaBucket,
  type AreaView,
} from '../camera-areas.js'
import { camerasInBucket, locationsOf, type LocatableCamera } from '../camera-locations.js'
import { locationFacetGroups } from '../location-facet.js'
import { parseCameraAreas } from '../../../data/use-camera-areas.js'

const area = (id: string, name: string, parentId: string | null = null, extra: Partial<AreaView> = {}): AreaView => ({
  id, name, parentId, icon: null, order: null, ...extra,
})

const AREAS: readonly AreaView[] = [
  area('zone_a', 'Alpha wing'),
  area('room_a1', 'Pantry', 'zone_a'),
  area('room_a2', 'Study', 'zone_a'),
  area('zone_b', 'Beta wing'),
  area('zone_b1', 'Beta upper', 'zone_b'),
  area('room_b1', 'Loft', 'zone_b1'),
  area('room_empty', 'Unused'),
]

const CAMS: readonly LocatableCamera[] = [
  { id: 1, location: null, areaId: 'room_a1' },
  { id: 2, location: null, areaId: 'zone_a' },
  { id: 3, location: null, areaId: 'room_b1' },
  { id: 4, location: null, areaId: null },
]

const ids = (cams: readonly LocatableCamera[]) => cams.map((c) => c.id)

describe('area facet rows', () => {
  it('is what the old label path could not offer: no locations at all', () => {
    expect(locationsOf(CAMS)).toEqual([])
  })

  it('splits parents (Zones) from leaves (Locations) and drops areas without cameras', () => {
    const facet = buildAreaFacet(CAMS, AREAS)
    expect(facet?.zones.map((z) => z.label)).toEqual(['Alpha wing', 'Beta upper', 'Beta wing'])
    expect(facet?.rooms.map((r) => r.label)).toEqual(['Loft', 'Pantry'])
  })

  it('is null without areas or without a camera on one (older hub)', () => {
    expect(buildAreaFacet(CAMS, [])).toBeNull()
    expect(buildAreaFacet([{ areaId: null }], AREAS)).toBeNull()
  })

  it('takes the area icon, falling back to the location icon by name', () => {
    const icons = new Map([['pantry', 'utensils' as const]])
    const withIcon = [...AREAS.filter((a) => a.id !== 'room_b1'), area('room_b1', 'Loft', 'zone_b1', { icon: 'bed-double' })]
    const facet = buildAreaFacet(CAMS, withIcon, icons)
    expect(facet?.rooms.find((r) => r.label === 'Loft')?.icon).toBe('bed-double')
    expect(facet?.rooms.find((r) => r.label === 'Pantry')?.icon).toBe('utensils')
  })

  it('renders as the same two groups', () => {
    const groups = locationFacetGroups({
      locations: [], zones: [], favouriteCount: 0,
      areas: buildAreaFacet(CAMS, AREAS) ?? { zones: [], rooms: [] },
      labels: { all: 'All', favourites: 'Fav', zones: 'Zones', locations: 'Locations' },
    })
    expect(groups.map((g) => g.id)).toEqual(['main', 'zones', 'locations'])
    expect(groups[1]?.options[0]?.value).toBe(areaBucket('zone_a'))
  })
})

describe('what an area bucket selects', () => {
  it('a room selects its own cameras', () => {
    expect(ids(camerasInBucket(CAMS, areaBucket('room_a1'), new Set(), [], AREAS))).toEqual([1])
  })

  it('a zone selects descendants and cameras directly on it', () => {
    expect(ids(camerasInAreaBucket(CAMS, areaBucket('zone_a'), AREAS))).toEqual([1, 2])
    expect(ids(camerasInAreaBucket(CAMS, areaBucket('zone_b'), AREAS))).toEqual([3])
  })

  it('a vanished area selects nothing, not everything', () => {
    expect(camerasInBucket(CAMS, areaBucket('gone'), new Set(), [], AREAS)).toEqual([])
  })

  it('survives a parentId cycle', () => {
    const cyc = [area('x', 'X', 'y'), area('y', 'Y', 'x')]
    expect(ids(camerasInAreaBucket([{ id: 1, location: null, areaId: 'y' }], areaBucket('x'), cyc))).toEqual([1])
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

describe('legacy buckets are unchanged with the default areas', () => {
  const legacy: readonly LocatableCamera[] = [
    { id: 1, location: 'Kitchen' },
    { id: 2, location: 'Garden' },
    { id: 3, location: null },
  ]
  const zones = [{ zoneKey: 'inside', label: 'Inside', locationKeys: ['kitchen'] }]

  it('fav selects the starred cameras', () => {
    expect(ids(camerasInBucket(legacy, 'fav', new Set([2, 3])))).toEqual([2, 3])
  })

  it('l:<x> selects by folded location', () => {
    expect(ids(camerasInBucket(legacy, 'l:garden', new Set()))).toEqual([2])
  })

  it('z:<x> selects the zone members, and an unknown zone nothing', () => {
    expect(ids(camerasInBucket(legacy, 'z:inside', new Set(), zones))).toEqual([1])
    expect(camerasInBucket(legacy, 'z:gone', new Set(), zones)).toEqual([])
  })
})
