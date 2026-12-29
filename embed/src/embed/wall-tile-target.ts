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

/** Once enlarged, a tile shrinks back only below this short side (hysteresis). */
export const SHRINK_BELOW_SHORT_SIDE = 440

/**
 * The enlarged verdict, with memory. `undefined` = not decided yet: the cell
 * has not been measured and no span says it is big, so the tile must not pick a
 * stream (it would mount on low and remount on adaptive at boot). A span of
 * more than one cell is always enlarged. Otherwise the tile enlarges at
 * `ENLARGED_MIN_SHORT_SIDE` and shrinks back only below
 * `SHRINK_BELOW_SHORT_SIDE`, so a drag across the bar does not flap.
 */
export function nextEnlarged(
  previous: boolean | undefined,
  cellW: number | undefined,
  cellH: number | undefined,
  span: CellSpan | undefined,
): boolean | undefined {
  if (span !== undefined && (span.cw > 1 || span.ch > 1)) return true
  if (cellW === undefined || cellH === undefined) return previous
  const short = Math.min(cellW, cellH)
  if (short >= ENLARGED_MIN_SHORT_SIDE) return true
  if (short < SHRINK_BELOW_SHORT_SIDE) return false
  return previous ?? false
}

/** The stream a tile asks for, and the mode that keys its player. */
export interface WallTileStream {
  readonly target: Exclude<WebrtcTarget, { readonly kind: 'cam-stream' }>
  /** `auto-low` | `auto-adaptive` | the pinned tier — part of the player key. */
  readonly mode: string
}

/**
 * `lowMissing`: the hub answered that this camera has no low profile; a profile
 * target is not resolved by falling back, so the tile asks adaptive instead.
 */
export function wallTileStream(
  quality: GridQuality,
  enlarged: boolean | undefined,
  lowMissing: boolean,
): WallTileStream | null {
  if (quality !== 'auto') return { target: { kind: 'profile', profile: quality }, mode: quality }
  if (enlarged === undefined && !lowMissing) return null
  if (enlarged || lowMissing) return { target: { kind: 'adaptive' }, mode: 'auto-adaptive' }
  return { target: { kind: 'profile', profile: 'low' }, mode: 'auto-low' }
}

/** The tile's offer call, as the wall wraps it. */
export type OfferFn<Args extends readonly unknown[], R> = (
  target: WebrtcTarget,
  ...rest: Args
) => Promise<R>

/**
 * Wrap the offer so an `auto` tile whose LOW profile the hub refuses reports it
 * (once the tile has switched to adaptive, no profile target is offered, so the
 * report cannot repeat). The error is always rethrown: the player's own retry
 * then runs against the new target. A pinned tier surfaces the error as is.
 */
export function withLowFallback<Args extends readonly unknown[], R>(
  offer: OfferFn<Args, R>,
  isAuto: boolean,
  onLowMissing: () => void,
): OfferFn<Args, R> {
  return async (target, ...rest) => {
    try {
      return await offer(target, ...rest)
    } catch (err) {
      if (isAuto && target.kind === 'profile' && isProfileUnassignedError(err)) onLowMissing()
      throw err
    }
  }
}

/** The hub's refusal of a profile no slot serves (`webrtc-session`). */
export function isProfileUnassignedError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return /profile "\w+" has no source assigned/.test(message)
}
