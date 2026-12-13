/**
 * The location picker's own vocabulary: which bucket a selection is, and which
 * cameras it selects. The buckets are Favourites, the hub's areas and "no
 * area" (`camera-areas.ts`); `null` selects everything.
 *
 * Pure, so the rules are testable without a screen.
 */
import {
  camerasInAreaBucket,
  camerasWithoutArea,
  areaBucket,
  isAreaBucket,
  NO_AREA_BUCKET,
  type AreaView,
} from './camera-areas.js'

/** A camera, reduced to what bucketing needs. */
export interface LocatableCamera {
  readonly id: number
  /** The hub's area for this camera; `null` or absent when it has none. */
  readonly areaId?: string | null
}

/** A bucket the picker offers. `null` selects everything. */
export type LocationBucket = string | null

/**
 * The shortlist bucket. NOT an area: it selects by the operator's own stars,
 * which is why it can be empty and still exist.
 */
export const FAVOURITES_BUCKET = 'fav'

/** Whether this string names a bucket the picker still has (a stale one is not). */
export function isKnownBucket(bucket: string): boolean {
  return bucket === FAVOURITES_BUCKET || bucket === NO_AREA_BUCKET || isAreaBucket(bucket)
}

/**
 * The bucket as the screen should treat it: an area the hub no longer reports
 * is "All" (`null`), exactly like a selection from before the filter read
 * areas — the chip then reads "All" and the list agrees with it.
 */
export function resolveBucket(bucket: LocationBucket, areas: readonly AreaView[]): LocationBucket {
  if (bucket === null) return null
  if (!isKnownBucket(bucket)) return null
  if (isAreaBucket(bucket) && !areas.some((a) => areaBucket(a.id) === bucket)) return null
  return bucket
}

/**
 * The cameras a bucket selects.
 *
 * `null` gives all of them. Favourites gives the shortlist IN THE LIST'S ORDER
 * rather than the shortlist's, so the page does not reshuffle when a camera is
 * starred. An area the hub no longer reports, or a string that is not a bucket
 * at all (a selection from before the filter read areas), is "All" — the chip
 * says "All" for it, so the list must too.
 */
export function camerasInBucket<T extends LocatableCamera>(
  cameras: readonly T[],
  bucket: LocationBucket,
  favourites: ReadonlySet<number>,
  areas: readonly AreaView[] = [],
): readonly T[] {
  const resolved = resolveBucket(bucket, areas)
  if (resolved === null) return cameras
  bucket = resolved
  if (bucket === FAVOURITES_BUCKET) return cameras.filter((c) => favourites.has(c.id))
  if (bucket === NO_AREA_BUCKET) return camerasWithoutArea(cameras, areas)
  if (isAreaBucket(bucket)) return camerasInAreaBucket(cameras, bucket, areas)
  return cameras
}
