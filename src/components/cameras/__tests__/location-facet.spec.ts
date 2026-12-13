import { describe, expect, it } from 'vitest'

import { areaBucket, NO_AREA_BUCKET, buildAreaFacet, type AreaView } from '../camera-areas.js'
import { FAVOURITES_BUCKET } from '../camera-locations.js'
import {
  FAVOURITES_ICON_ID,
  LOCATION_ALL_VALUE,
  bucketToValue,
  camerasFiltersNarrowed,
  locationFacetActive,
  locationFacetGroups,
  locationFacetValue,
  valueToBucket,
} from '../location-facet.js'

const labels = { all: 'All', favourites: 'Favourites', noArea: 'No area' }
const area = (id: string, name: string, parentId: string | null = null, order: number | null = null): AreaView => ({
  id, name, parentId, icon: null, order,
})
const AREAS = [area('z1', 'Upstairs'), area('r1', 'Den', 'z1'), area('r2', 'Attic', 'z1'), area('y1', 'Yard')]

describe('location facet rows', () => {
  it('without an area tree it is Favourites and All only', () => {
    const groups = locationFacetGroups({ favouriteCount: 2, labels })
    expect(groups.map((g) => g.id)).toEqual(['main'])
    expect(groups[0]?.options.map((o) => o.value)).toEqual([FAVOURITES_BUCKET, LOCATION_ALL_VALUE])
    expect(groups[0]?.options[0]?.iconId).toBe(FAVOURITES_ICON_ID)
  })

  it('Favourites states its count only when something is starred', () => {
    expect(locationFacetGroups({ favouriteCount: 2, labels })[0]?.options[0]?.count).toBe(2)
    expect(locationFacetGroups({ favouriteCount: 0, labels })[0]?.options[0]?.count).toBeUndefined()
  })

  it('draws one untitled tree: a zone with its rooms nested, the leaves, then No area', () => {
    const areas = buildAreaFacet(
      [{ areaId: 'r1' }, { areaId: 'y1' }, { areaId: null }],
      AREAS,
    )
    const groups = locationFacetGroups({ favouriteCount: 0, areas, labels })
    expect(groups.map((g) => [g.id, g.title])).toEqual([
      ['main', ''],
      ['areas', ''],
    ])
    const rows = groups[1]?.options ?? []
    expect(rows.map((o) => o.value)).toEqual([areaBucket('z1'), areaBucket('y1'), NO_AREA_BUCKET])
    expect(rows[0]?.children?.map((o) => o.value)).toEqual([areaBucket('r1')])
    expect(rows[1]?.children).toBeUndefined()
  })

  it('a selector row maps to the screen’s bucket and back; All is null', () => {
    expect(valueToBucket(LOCATION_ALL_VALUE)).toBeNull()
    expect(bucketToValue(null)).toBe(LOCATION_ALL_VALUE)
    for (const bucket of [FAVOURITES_BUCKET, areaBucket('z1'), NO_AREA_BUCKET]) {
      expect(valueToBucket(bucketToValue(bucket))).toBe(bucket)
    }
  })

  it('the chip says the picked row, All at rest, and narrows for a known bucket only', () => {
    const areas = buildAreaFacet([{ areaId: 'r1' }], AREAS)
    const groups = locationFacetGroups({ favouriteCount: 0, areas, labels })
    expect(locationFacetValue(groups, null)).toBe('All')
    expect(locationFacetValue(groups, areaBucket('r1'))).toBe('Den')
    expect(locationFacetActive(FAVOURITES_BUCKET)).toBe(true)
    expect(locationFacetActive(areaBucket('r1'))).toBe(true)
    // A selection from before the filter read areas is All, not a narrowing.
    expect(locationFacetActive('l:garden')).toBe(false)
    expect(locationFacetValue(groups, 'z:upstairs')).toBe('All')
  })
})

describe('when Reset is offered', () => {
  const rest = { bucket: null, motionOrder: false, reelKind: 'default' as const }
  it('not while everything is default', () => {
    expect(camerasFiltersNarrowed(rest)).toBe(false)
  })
  it('for each of the three, alone', () => {
    expect(camerasFiltersNarrowed({ ...rest, bucket: 'fav' })).toBe(true)
    expect(camerasFiltersNarrowed({ ...rest, motionOrder: true })).toBe(true)
    expect(camerasFiltersNarrowed({ ...rest, reelKind: 'all' })).toBe(true)
    expect(camerasFiltersNarrowed({ ...rest, reelKind: 'selection' })).toBe(true)
  })
  it('a stale bucket is All, so it does not offer Reset', () => {
    expect(camerasFiltersNarrowed({ ...rest, bucket: 'l:garden' })).toBe(false)
  })
})
