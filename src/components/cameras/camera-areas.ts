/**
 * The Cameras filter over the hub's AREA tree (planning#1195).
 *
 * A hub on the recursive area model reports no `location` label per camera:
 * a camera carries an `areaId`, and the areas form a tree (rooms under zones,
 * zones may be top-level, any depth). The picker offers an area when it or any
 * descendant holds a camera; an area that has children is a zone, a leaf a
 * location. Selecting an area selects its cameras AND every descendant's.
 *
 * Pure, so the rules are testable without a screen. An older hub (no
 * `listAreas`, or no camera with an `areaId`) never reaches this module's
 * output: {@link buildAreaFacet} answers `null` and the screen keeps the
 * label + site-zone path.
 *
 * Declared structurally here, not imported from `@dominevo/types` (see
 * `ZoneView` in `camera-locations.ts` for the trap).
 */
import { locationIconFor, type DrawableLocationIcon } from './location-icons.js'

/** An area as the filter needs it. `icon` is `null` when nobody chose one. */
export interface AreaView {
  readonly id: string
  readonly name: string
  readonly parentId: string | null
  readonly icon: DrawableLocationIcon | null
  readonly order: number | null
}

/** A camera reduced to what area bucketing needs. */
export interface AreaLocatableCamera {
  readonly areaId?: string | null
}

/** One selector row: the bucket it selects, its name, its glyph. */
export interface AreaOption {
  readonly bucket: string
  readonly label: string
  readonly icon: DrawableLocationIcon | null
}

/** The rows the facet offers in area mode. */
export interface AreaFacet {
  readonly zones: readonly AreaOption[]
  readonly rooms: readonly AreaOption[]
}

const AREA_PREFIX = 'a:'

/** Prefixed like `l:` / `z:`, so an area never collides with a label bucket. */
export function areaBucket(areaId: string): string {
  return `${AREA_PREFIX}${areaId}`
}

export function isAreaBucket(bucket: string): boolean {
  return bucket.startsWith(AREA_PREFIX)
}

/** The area and every descendant. An unknown id includes nothing; a parentId
 *  cycle terminates (each id is visited once). */
export function areaDescendants(areas: readonly AreaView[], areaId: string): ReadonlySet<string> {
  if (!areas.some((a) => a.id === areaId)) return new Set<string>()
  const out = new Set<string>([areaId])
  const queue = [areaId]
  while (queue.length > 0) {
    const current = queue.pop()
    for (const area of areas) {
      if (area.parentId === current && !out.has(area.id)) {
        out.add(area.id)
        queue.push(area.id)
      }
    }
  }
  return out
}

/** Whether any camera sits on an area this list knows — area mode's gate. */
export function hasAreaCameras(
  cameras: readonly AreaLocatableCamera[],
  areas: readonly AreaView[],
): boolean {
  const known = new Set(areas.map((a) => a.id))
  return cameras.some((c) => c.areaId != null && known.has(c.areaId))
}

/** The cameras an area bucket selects; an area this list no longer has selects NOTHING. */
export function camerasInAreaBucket<T extends AreaLocatableCamera>(
  cameras: readonly T[],
  bucket: string,
  areas: readonly AreaView[],
): readonly T[] {
  const members = areaDescendants(areas, bucket.slice(AREA_PREFIX.length))
  if (members.size === 0) return []
  return cameras.filter((c) => c.areaId != null && members.has(c.areaId))
}

function byOrderThenName(a: AreaView, b: AreaView): number {
  if (a.order !== null && b.order !== null && a.order !== b.order) return a.order - b.order
  if (a.order !== null && b.order === null) return -1
  if (a.order === null && b.order !== null) return 1
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
}

/**
 * The zone and location rows, or `null` when the area model is not in play
 * (no areas answered, or no camera sits on one) — the caller then keeps the
 * label + site-zone rows.
 */
export function buildAreaFacet(
  cameras: readonly AreaLocatableCamera[],
  areas: readonly AreaView[],
  icons?: ReadonlyMap<string, DrawableLocationIcon>,
): AreaFacet | null {
  if (!hasAreaCameras(cameras, areas)) return null
  const holders = new Set<string>()
  for (const c of cameras) if (c.areaId != null) holders.add(c.areaId)
  const parents = new Set<string>()
  for (const a of areas) if (a.parentId !== null) parents.add(a.parentId)
  const zones: AreaOption[] = []
  const rooms: AreaOption[] = []
  for (const area of [...areas].sort(byOrderThenName)) {
    const members = areaDescendants(areas, area.id)
    if (![...members].some((id) => holders.has(id))) continue
    const icon =
      area.icon ?? (icons === undefined ? null : locationIconFor(icons, area.name))
    const option: AreaOption = { bucket: areaBucket(area.id), label: area.name, icon }
    if (parents.has(area.id)) zones.push(option)
    else rooms.push(option)
  }
  return { zones, rooms }
}
