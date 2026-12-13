/**
 * The Cameras screen's location facet as a selector's data: which rows the
 * single choice offers, and how a row's value maps to the screen's bucket.
 *
 * The screen holds a {@link LocationBucket} (`null` = every camera); a selector
 * row needs a string, so "All" is the one value that is not a bucket.
 */
import type { SelectorGroup, SelectorOption } from '@dominevo/ui-library/headless'
import { flattenSelectorOptions } from '../ui/selector/selector-rows.js'
import { NO_AREA_BUCKET, type AreaFacet, type AreaOption } from './camera-areas.js'
import {
  FAVOURITES_BUCKET,
  isKnownBucket,
  type LocationBucket,
} from './camera-locations.js'

/** The row of "every camera". Bucket strings are `fav`, `a:…`, `no-area`, so it cannot collide. */
export const LOCATION_ALL_VALUE = 'all'

/** The glyph id of the Favourites row (not a catalog key; the renderer maps it to the heart). */
export const FAVOURITES_ICON_ID = 'favourites'

export interface LocationFacetInput {
  readonly favouriteCount: number
  /** The hub's area rows; `null`/absent while the tree is unanswered or empty. */
  readonly areas?: AreaFacet | null
  readonly labels: {
    readonly all: string
    readonly favourites: string
    readonly noArea: string
  }
}

export function bucketToValue(bucket: LocationBucket): string {
  return bucket ?? LOCATION_ALL_VALUE
}

export function valueToBucket(value: string): LocationBucket {
  return value === LOCATION_ALL_VALUE ? null : value
}

const asOption = (o: AreaOption): SelectorOption => ({
  value: o.bucket,
  label: o.label,
  ...(o.icon === null ? {} : { iconId: o.icon }),
  ...(o.children.length > 0 ? { children: o.children.map(asOption) } : {}),
})

/**
 * Rows: Favourites (with its count — an empty shortlist is worth knowing
 * before pressing into it), All, then the area tree in one untitled section:
 * each top-level area with its sub-areas nested (and indented) under it, the
 * top-level areas without children, and "No area" last when some camera has
 * none. No section titles: a zone's own row is its heading, a title would say
 * the same name twice. Without an area tree only Favourites and All.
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
  const groups: SelectorGroup[] = [{ id: 'main', title: '', options: first }]
  const areas = input.areas ?? null
  if (areas === null) return groups
  const rows: SelectorOption[] = areas.options.map(asOption)
  if (areas.hasNoArea) rows.push({ value: NO_AREA_BUCKET, label: labels.noArea })
  const sections: SelectorGroup[] = rows.length > 0 ? [{ id: 'areas', title: '', options: rows }] : []
  return [...groups, ...sections]
}

/** The chip's answer: the picked row's label, "All" at rest (and for a stale bucket). */
export function locationFacetValue(groups: readonly SelectorGroup[], bucket: LocationBucket): string {
  const value = bucketToValue(bucket)
  const rows = groups.flatMap((g) => flattenSelectorOptions(g.options)).map((e) => e.option)
  return (
    rows.find((o) => o.value === value)?.label ??
    rows.find((o) => o.value === LOCATION_ALL_VALUE)?.label ??
    ''
  )
}

/** Whether the facet narrows: any known bucket but "All". A stale one is "All". */
export function locationFacetActive(bucket: LocationBucket): boolean {
  return bucket !== null && isKnownBucket(bucket)
}

/**
 * Whether anything on the Cameras filter bar is off its default — the one
 * condition that shows Reset. The reel's default is the preset (`default`);
 * a stale area bucket counts as All, as everywhere else.
 */
export function camerasFiltersNarrowed(input: {
  readonly bucket: LocationBucket
  readonly motionOrder: boolean
  readonly reelKind: 'all' | 'default' | 'selection'
}): boolean {
  return locationFacetActive(input.bucket) || input.motionOrder || input.reelKind !== 'default'
}
