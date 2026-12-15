/**
 * wall-tile-target — which stream a wall tile asks for (planning#1260).
 *
 * A wall of many cameras cannot afford each tile's adaptive ladder climbing to
 * the main stream: the ladder starts on the low rung but a probe then climbs it.
 * So on a wall, `auto` means the camera's LOW stream while the tile is small,
 * and today's adaptive ladder only once the tile is enlarged. A pinned tier is
 * the operator's word and is passed through untouched.
 *
 * Pure so the verdict is asserted: the tile remounts its player when the verdict
 * flips, never on a resize tick.
 */
import type { WebrtcTarget } from '@dominevo/ui-library'
import type { GridQuality } from './embed-grid-config'
import type { CellSpan } from './grid-layout'

/** Short side (CSS px) from which a tile counts as enlarged. */
export const ENLARGED_MIN_SHORT_SIDE = 480

/** Enlarged = spans more than one grid cell, or its short side reaches the bar. */
export function isTileEnlarged(
  cellW: number | undefined,
  cellH: number | undefined,
  span: CellSpan | undefined,
): boolean {
  if (span !== undefined && (span.cw > 1 || span.ch > 1)) return true
  if (cellW === undefined || cellH === undefined) return false
  return Math.min(cellW, cellH) >= ENLARGED_MIN_SHORT_SIDE
}

/** The stream a tile asks for, and the mode that keys its player. */
export interface WallTileStream {
  readonly target: WebrtcTarget
  /** `auto-low` | `auto-adaptive` | the pinned tier — part of the player key. */
  readonly mode: string
}

/**
 * `lowMissing`: the hub answered that this camera has no low profile; a profile
 * target is not resolved by falling back, so the tile asks adaptive instead.
 */
export function wallTileStream(
  quality: GridQuality,
  enlarged: boolean,
  lowMissing: boolean,
): WallTileStream {
  if (quality !== 'auto') return { target: { kind: 'profile', profile: quality }, mode: quality }
  if (enlarged || lowMissing) return { target: { kind: 'adaptive' }, mode: 'auto-adaptive' }
  return { target: { kind: 'profile', profile: 'low' }, mode: 'auto-low' }
}

/** The hub's refusal of a profile no slot serves (`webrtc-session`). */
export function isProfileUnassignedError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return /profile "\w+" has no source assigned/.test(message)
}
