/**
 * The Cameras filter over the hub's AREA tree (planning#1195).
 *
 * A camera carries an `areaId`; areas form a tree through `parentId` (rooms
 * under zones, zones top-level, any depth). There is no kind field, so what is
 * a "zone" is only ever read from the tree: an area with children.
 *
 * The facet is one section per top-level area that holds cameras (itself or a
 * descendant): the area first (it selects itself and its descendants), then its
 * descendant areas that hold cameras, depth-first. After them one section of
 * the top-level areas that have no children, and a "No area" row when a camera
 * has none. Sorted by `order`, then name.
 *
 * Pure, so the rules are testable without a screen. Declared structurally, not
 * imported from `@dominevo/types` (see `location-icons.ts` for the trap).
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

/** One titled run of rows. `title` is `''` for the untitled trailing section. */
export interface AreaSection {
  readonly id: string
  readonly title: string
  readonly options: readonly AreaOption[]
}

/** The rows the facet offers after Favourites and All. */
export interface AreaFacet {
  readonly sections: readonly AreaSection[]
  /** At least one camera has no area, or one this list does not know. */
  readonly hasNoArea: boolean
}

const AREA_PREFIX = 'a:'

/** The bucket of the cameras without a (known) area. Not `a:`-prefixed, so no area id can collide. */
export const NO_AREA_BUCKET = 'no-area'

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

function knownAreaIds(areas: readonly AreaView[]): ReadonlySet<string> {
  return new Set(areas.map((a) => a.id))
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

/** The cameras with no area, or with one the list does not know. */
export function camerasWithoutArea<T extends AreaLocatableCamera>(
  cameras: readonly T[],
  areas: readonly AreaView[],
): readonly T[] {
  const known = knownAreaIds(areas)
  return cameras.filter((c) => c.areaId == null || !known.has(c.areaId))
}

function byOrderThenName(a: AreaView, b: AreaView): number {
  if (a.order !== null && b.order !== null && a.order !== b.order) return a.order - b.order
  if (a.order !== null && b.order === null) return -1
  if (a.order === null && b.order !== null) return 1
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
}

/**
 * The area sections, or `null` when there is nothing to offer (no areas
 * answered) — the facet is then Favourites and All only.
 */
export function buildAreaFacet(
  cameras: readonly AreaLocatableCamera[],
  areas: readonly AreaView[],
  icons?: ReadonlyMap<string, DrawableLocationIcon>,
): AreaFacet | null {
  if (areas.length === 0) return null
  const known = knownAreaIds(areas)
  const holders = new Set<string>()
  for (const c of cameras) if (c.areaId != null && known.has(c.areaId)) holders.add(c.areaId)
  const hasNoArea = camerasWithoutArea(cameras, areas).length > 0

  const sorted = [...areas].sort(byOrderThenName)
  const childrenOf = new Map<string, AreaView[]>()
  const roots: AreaView[] = []
  for (const area of sorted) {
    if (area.parentId !== null && known.has(area.parentId) && area.parentId !== area.id) {
      const list = childrenOf.get(area.parentId) ?? []
      list.push(area)
      childrenOf.set(area.parentId, list)
    } else {
      roots.push(area)
    }
  }
  const holds = (area: AreaView): boolean =>
    [...areaDescendants(areas, area.id)].some((id) => holders.has(id))
  const option = (area: AreaView): AreaOption => ({
    bucket: areaBucket(area.id),
    label: area.name,
    icon: area.icon ?? (icons === undefined ? null : locationIconFor(icons, area.name)),
  })
  // Depth-first, children in order; an id is emitted once so a cycle cannot loop.
  const descendantsHolding = (area: AreaView, seen: Set<string>): AreaOption[] => {
    const out: AreaOption[] = []
    for (const child of childrenOf.get(area.id) ?? []) {
      if (seen.has(child.id)) continue
      seen.add(child.id)
      if (holds(child)) out.push(option(child), ...descendantsHolding(child, seen))
    }
    return out
  }

  const sections: AreaSection[] = []
  const loose: AreaOption[] = []
  for (const root of roots) {
    if (!holds(root)) continue
    if ((childrenOf.get(root.id) ?? []).length === 0) {
      loose.push(option(root))
      continue
    }
    sections.push({
      id: `area-${root.id}`,
      title: root.name,
      options: [option(root), ...descendantsHolding(root, new Set([root.id]))],
    })
  }
  if (loose.length > 0) sections.push({ id: 'area-other', title: '', options: loose })
  if (sections.length === 0 && !hasNoArea) return null
  return { sections, hasNoArea }
}
