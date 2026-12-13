/**
 * wall-grids — the grids the Wall offers, derived in ONE pure place (planning#1199).
 *
 * The Wall's picker has three sections:
 *
 *   • Smart      — Favourites, Motion (the cameras that moved most recently,
 *                  capped at the live budget) and All (listed after the locations);
 *   • Locations  — the PARENTS of the hub's area tree (an area with sub-areas,
 *                  e.g. a zone) holding at least {@link MIN_LOCATION_CAMERAS}
 *                  cameras, itself or in a descendant;
 *   • My grids   — the operator's saved grids of this hub.
 *
 * Every entry has a stable key: `fav | motion | all | a:<areaId> | g:<gridId>`.
 * A derived grid (everything but `g:`) is never written to `grid-store`; the
 * wall renders it from the list built here, and its view settings (layout,
 * quality, bar position) live under {@link derivedGridLocalId}.
 *
 * Unanswered is not empty. `areas` is `undefined` while the hub has not
 * answered (or answered with an error): the Locations section is then simply
 * absent and `areasKnown` is false, never "this hub has no zones".
 */
import {
  areaDescendants,
  type AreaLocatableCamera,
  type AreaView,
} from '../components/cameras/camera-areas.js'
import type { DrawableLocationIcon } from '../components/cameras/location-icons.js'
import type { MotionRecency } from '../data/motion-recency.js'
import type { Grid } from '../store/grid-store.js'

/** A location is offered only when it holds at least this many cameras. */
export const MIN_LOCATION_CAMERAS = 2

export type WallGridKey = string

export type WallGridKind = 'favourites' | 'motion' | 'all' | 'location' | 'own'

/** The picker section an entry belongs to. */
export type WallGridSection = 'smart' | 'locations' | 'mine'

export const FAVOURITES_KEY = 'fav'
export const MOTION_KEY = 'motion'
export const ALL_KEY = 'all'
const AREA_KEY_PREFIX = 'a:'
const OWN_KEY_PREFIX = 'g:'

/** A camera as the Wall's grids need it. */
export interface WallCamera extends AreaLocatableCamera {
  readonly id: number
}

/** One entry of the picker. */
export interface WallGrid {
  readonly key: WallGridKey
  readonly kind: WallGridKind
  readonly section: WallGridSection
  /** The name to draw, for a location or an own grid; `null` for a smart grid (its label is a translated key). */
  readonly name: string | null
  readonly icon: DrawableLocationIcon | null
  /** The cameras on the wall, in display order. */
  readonly cameraIds: readonly number[]
  /** The saved grid behind an `own` entry. */
  readonly grid: Grid | null
}

export interface WallGridSet {
  readonly entries: readonly WallGrid[]
  /** True once the hub answered the area read; false while pending or failed. */
  readonly areasKnown: boolean
}

export interface WallGridsInput {
  readonly cameras: readonly WallCamera[]
  /** `undefined` = not answered. `[]` = answered with no areas. */
  readonly areas: readonly AreaView[] | undefined
  readonly favouriteIds: ReadonlySet<number>
  readonly motionRecency: MotionRecency
  /** The live budget; Motion shows this many cameras at most. */
  readonly motionCount: number
  /** The Motion members on screen, in tile order (kept stable by `stabilizeMotionMembers`); wins over the recency ranking. */
  readonly motionMembers?: readonly number[]
  /** The saved grids of the active hub. */
  readonly ownGrids: readonly Grid[]
}

export function areaGridKey(areaId: string): WallGridKey {
  return `${AREA_KEY_PREFIX}${areaId}`
}

export function ownGridKey(gridId: string): WallGridKey {
  return `${OWN_KEY_PREFIX}${gridId}`
}

/** The saved grid id behind an `own` key, or `null` for a derived grid. */
export function ownGridIdOf(key: WallGridKey): string | null {
  return key.startsWith(OWN_KEY_PREFIX) ? key.slice(OWN_KEY_PREFIX.length) : null
}

/** The key of a derived grid is also its id in the device-local view store. */
export function derivedGridLocalId(key: WallGridKey): string {
  return `auto:${key}`
}

function byOrderThenName(a: AreaView, b: AreaView): number {
  if (a.order !== null && b.order !== null && a.order !== b.order) return a.order - b.order
  if (a.order !== null && b.order === null) return -1
  if (a.order === null && b.order !== null) return 1
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
}

/** Area parents (an area some other known area names as its parent), ordered. */
function locationEntries(
  cameras: readonly WallCamera[],
  areas: readonly AreaView[],
): readonly WallGrid[] {
  const known = new Set(areas.map((a) => a.id))
  const parentIds = new Set<string>()
  for (const a of areas) {
    if (a.parentId !== null && a.parentId !== a.id && known.has(a.parentId)) parentIds.add(a.parentId)
  }
  const out: WallGrid[] = []
  for (const area of [...areas].sort(byOrderThenName)) {
    if (!parentIds.has(area.id)) continue
    const members = areaDescendants(areas, area.id)
    const cameraIds = cameras.filter((c) => c.areaId != null && members.has(c.areaId)).map((c) => c.id)
    if (cameraIds.length < MIN_LOCATION_CAMERAS) continue
    out.push({
      key: areaGridKey(area.id),
      kind: 'location',
      section: 'locations',
      name: area.name,
      icon: area.icon,
      cameraIds,
      grid: null,
    })
  }
  return out
}

/**
 * The picker's entries, in the board's order: Favourites (always, even at 0),
 * Motion (absent when no camera has ever moved), the locations, All (present
 * whenever there is a camera), then the operator's grids.
 */
export function buildWallGrids(input: WallGridsInput): WallGridSet {
  const { cameras, areas, favouriteIds, motionRecency, motionCount, motionMembers, ownGrids } = input
  const entries: WallGrid[] = []
  const smart = (key: string, kind: WallGridKind, cameraIds: readonly number[]): void => {
    entries.push({ key, kind, section: 'smart', name: null, icon: null, cameraIds, grid: null })
  }
  if (cameras.length === 0 && ownGrids.length === 0) return { entries, areasKnown: areas !== undefined }

  // Favourites is always listed, even at 0: it is how the operator learns the
  // shortlist exists. It is only the DEFAULT when it holds something.
  smart(
    FAVOURITES_KEY,
    'favourites',
    cameras.filter((c) => favouriteIds.has(c.id)).map((c) => c.id),
  )
  const cameraIds = new Set(cameras.map((c) => c.id))
  const moved =
    motionMembers !== undefined
      ? motionMembers.filter((id) => cameraIds.has(id))
      : cameras
          .filter((c) => motionRecency.has(c.id))
          .map((c, index) => ({ id: c.id, at: motionRecency.get(c.id) ?? 0, index }))
          // `.sort()` on a fresh array, NOT `toSorted` — Hermes does not implement it.
          .sort((a, b) => b.at - a.at || a.index - b.index)
          .slice(0, Math.max(0, motionCount))
          .map((m) => m.id)
  // Motion is never blank: the cameras that moved most recently, however long
  // ago. A hub with no motion on record at all has no Motion entry.
  if (moved.length > 0) smart(MOTION_KEY, 'motion', moved)
  if (areas !== undefined) entries.push(...locationEntries(cameras, areas))
  if (cameras.length > 0) {
    smart(
      ALL_KEY,
      'all',
      cameras.map((c) => c.id),
    )
  }

  for (const grid of ownGrids) {
    entries.push({
      key: ownGridKey(grid.id),
      kind: 'own',
      section: 'mine',
      name: grid.name,
      icon: null,
      cameraIds: grid.cameraIds,
      grid,
    })
  }
  return { entries, areasKnown: areas !== undefined }
}

/**
 * Which grid the Wall opens on: the last one used if it still exists, else
 * Favourites, Motion, All, and finally the first grid of the operator's. `null`
 * only when nothing at all can be shown (no cameras, no grids).
 *
 * A key that no longer resolves (a removed zone, a deleted grid) falls through
 * to the default rather than showing an empty wall.
 */
export function resolveWallSelection(
  set: WallGridSet,
  lastKey: WallGridKey | null,
): WallGridKey | null {
  const has = (key: WallGridKey): boolean => set.entries.some((e) => e.key === key)
  if (lastKey !== null && has(lastKey)) return lastKey
  // An empty Favourites is listed but never the default.
  const filled = (key: WallGridKey): boolean => (findWallGrid(set, key)?.cameraIds.length ?? 0) > 0
  for (const key of [FAVOURITES_KEY, MOTION_KEY, ALL_KEY]) if (filled(key)) return key
  return set.entries.find((e) => e.section === 'mine')?.key ?? null
}

/** The entry for a key, if the set still carries it. */
export function findWallGrid(set: WallGridSet, key: WallGridKey | null): WallGrid | null {
  if (key === null) return null
  return set.entries.find((e) => e.key === key) ?? null
}
