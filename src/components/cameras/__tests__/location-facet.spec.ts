import { describe, expect, it } from 'vitest'

import { FAVOURITES_BUCKET, locationBucket, zoneBucket } from '../camera-locations.js'
import {
  FAVOURITES_ICON_ID,
  LOCATION_ALL_VALUE,
  bucketToValue,
  locationFacetActive,
  locationFacetGroups,
  locationFacetValue,
  valueToBucket,
  type LocationFacetInput,
} from '../location-facet.js'

const labels = { all: 'All', favourites: 'Favourites', zones: 'Zones', locations: 'Locations' }

const base: LocationFacetInput = {
  locations: ['Garden', 'Kitchen'],
  zones: [
    { zoneKey: 'upstairs', label: 'Upstairs', icon: null },
    { zoneKey: 'outside', label: 'Outside', icon: 'tree-pine' },
  ],
  favouriteCount: 2,
  labels,
}

describe('location facet rows (the strip’s old chips, as one single choice)', () => {
  it('lists Favourites and All first, then zones, then locations — in the strip’s old order', () => {
    const groups = locationFacetGroups(base)
    expect(groups.map((g) => g.id)).toEqual(['main', 'zones', 'locations'])
    expect(groups[0]?.options.map((o) => o.value)).toEqual([FAVOURITES_BUCKET, LOCATION_ALL_VALUE])
    expect(groups[1]?.options.map((o) => o.value)).toEqual([zoneBucket('upstairs'), zoneBucket('outside')])
    expect(groups[2]?.options.map((o) => o.value)).toEqual([locationBucket('Garden'), locationBucket('Kitchen')])
  })

  it('Favourites states its count only when something is starred', () => {
    expect(locationFacetGroups(base)[0]?.options[0]?.count).toBe(2)
    expect(locationFacetGroups({ ...base, favouriteCount: 0 })[0]?.options[0]?.count).toBeUndefined()
  })

  it('a hub with no zones, or no locations, draws no empty group', () => {
    expect(locationFacetGroups({ ...base, zones: [] }).map((g) => g.id)).toEqual(['main', 'locations'])
    expect(locationFacetGroups({ ...base, locations: [] }).map((g) => g.id)).toEqual(['main', 'zones'])
  })

  it('carries the icon the operator chose; a location with none draws none', () => {
    const icons = new Map([['garden', 'sun' as const]])
    const groups = locationFacetGroups({ ...base, icons })
    expect(groups[0]?.options[0]?.iconId).toBe(FAVOURITES_ICON_ID)
    expect(groups[1]?.options[1]?.iconId).toBe('tree-pine')
    expect(groups[1]?.options[0]?.iconId).toBeUndefined()
    expect(groups[2]?.options[0]?.iconId).toBe('sun')
    expect(groups[2]?.options[1]?.iconId).toBeUndefined()
  })

  it('a selector row maps to the screen’s bucket and back; All is null', () => {
    expect(valueToBucket(LOCATION_ALL_VALUE)).toBeNull()
    expect(bucketToValue(null)).toBe(LOCATION_ALL_VALUE)
    for (const bucket of [FAVOURITES_BUCKET, locationBucket('Garden'), zoneBucket('upstairs')]) {
      expect(valueToBucket(bucketToValue(bucket))).toBe(bucket)
    }
  })

  it('the chip says the picked row, All at rest, and narrows for anything else', () => {
    const groups = locationFacetGroups(base)
    expect(locationFacetValue(groups, null)).toBe('All')
    expect(locationFacetValue(groups, locationBucket('Kitchen'))).toBe('Kitchen')
    expect(locationFacetValue(groups, zoneBucket('upstairs'))).toBe('Upstairs')
    expect(locationFacetActive(null)).toBe(false)
    expect(locationFacetActive(FAVOURITES_BUCKET)).toBe(true)
  })
})
