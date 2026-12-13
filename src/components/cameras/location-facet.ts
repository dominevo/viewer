/**
 * The Cameras screen's location facet as a selector's data: which rows the
 * single choice offers, and how a row's value maps to the screen's bucket.
 *
 * The screen holds a {@link LocationBucket} (`null` = every camera); a selector
 * row needs a string, so "All" is the one value that is not a bucket. Favourites,
 * zones and locations keep their bucket strings, so `===` on state still works.
 */
import type { SelectorGroup, SelectorOption } from '@dominevo/ui-library/headless'
import {
  FAVOURITES_BUCKET,
  locationBucket,
  zoneBucket,
  type LocationBucket,
} from './camera-locations.js'
import type { AreaFacet } from './camera-areas.js'
import { locationIconFor, type DrawableLocationIcon } from './location-icons.js'

/** The row of "every camera". Bucket strings are `fav`, `z:…`, `l:…`, so it cannot collide. */
export const LOCATION_ALL_VALUE = 'all'

/** The glyph id of the Favourites row (not a catalog key; the renderer maps it to the heart). */
export const FAVOURITES_ICON_ID = 'favourites'

/** One zone, reduced to what the facet lists. */
export interface LocationFacetZone {
  readonly zoneKey: string
  readonly label: string
  readonly icon: DrawableLocationIcon | null
}

export interface LocationFacetInput {
  readonly locations: readonly string[]
  readonly zones: readonly LocationFacetZone[]
  readonly favouriteCount: number
  /** The hub's area rows. When present they REPLACE `zones` and `locations`. */
  readonly areas?: AreaFacet
  readonly icons?: ReadonlyMap<string, DrawableLocationIcon>
  readonly labels: {
    readonly all: string
    readonly favourites: string
    readonly zones: string
    readonly locations: string
  }
}

export function bucketToValue(bucket: LocationBucket): string {
  return bucket ?? LOCATION_ALL_VALUE
}

export function valueToBucket(value: string): LocationBucket {
  return value === LOCATION_ALL_VALUE ? null : value
}

/**
 * Rows in the strip's old order: Favourites (with its count — an empty
 * shortlist is worth knowing before pressing into it), All, the site zones
 * (the coarser question), then the locations. A group with no rows is dropped.
 */
export function locationFacetGroups(input: LocationFacetInput): readonly SelectorGroup[] {
  const { labels } = input
  const first: readonly SelectorOption[] = [
    {
      value: FAVOURITES_BUCKET,
      label: labels.favourites,
      ...(input.favouriteCount > 0 ? { count: input.favouriteCount } : {}),
      iconId: FAVOURITES_ICON_ID,
    },
    { value: LOCATION_ALL_VALUE, label: labels.all },
  ]
  // Area mode REPLACES the legacy zone/location rows: a hub on the area model
  // derives a camera's location from its area, so the label buckets would be empty.
  const asOption = (o: AreaFacet['zones'][number]): SelectorOption => ({
    value: o.bucket,
    label: o.label,
    ...(o.icon === null ? {} : { iconId: o.icon }),
  })
  const zones: readonly SelectorOption[] = input.areas !== undefined
    ? input.areas.zones.map(asOption)
    : input.zones.flatMap((zone) => {
    const value = zoneBucket(zone.zoneKey)
    return value === null
      ? []
      : [{ value, label: zone.label, ...(zone.icon === null ? {} : { iconId: zone.icon }) }]
  })
  const rooms: readonly SelectorOption[] = input.areas !== undefined
    ? input.areas.rooms.map(asOption)
    : input.locations.flatMap((name) => {
    const value = locationBucket(name)
    if (value === null) return []
    const icon = input.icons === undefined ? null : locationIconFor(input.icons, name)
    return [{ value, label: name, ...(icon === null ? {} : { iconId: icon }) }]
  })
  const groups: SelectorGroup[] = [{ id: 'main', title: '', options: first }]
  if (zones.length > 0) groups.push({ id: 'zones', title: labels.zones, options: zones })
  if (rooms.length > 0) groups.push({ id: 'locations', title: labels.locations, options: rooms })
  return groups
}

/** The chip's answer: the picked row's label, "All" at rest. */
export function locationFacetValue(groups: readonly SelectorGroup[], bucket: LocationBucket): string {
  const value = bucketToValue(bucket)
  for (const group of groups) {
    const found = group.options.find((o) => o.value === value)
    if (found !== undefined) return found.label
  }
  return groups.flatMap((g) => g.options).find((o) => o.value === LOCATION_ALL_VALUE)?.label ?? ''
}

/** Whether the facet narrows: any bucket but "All". */
export function locationFacetActive(bucket: LocationBucket): boolean {
  return bucket !== null
}
