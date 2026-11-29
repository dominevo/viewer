/**
 * occupancy-chips — the ONE description of the live occupancy strip, shared by
 * the viewer's React Native `OccupancyBadge` (single camera, Android wall) and
 * the embed's `TileOccupancy` (iOS / web wall). Two bundles cannot share a
 * component, so they share what a component is made of: WHICH chips draw, in
 * what order, and their metrics. Each renders the same list with the same sizes.
 */

/** Cap on class chips: a busy scene stays a compact strip. */
export const MAX_OCCUPANCY_CHIPS = 4

export interface OccupancyClassCountLike {
  readonly className: string
  readonly count: number
}

export type OccupancyChip =
  | { readonly kind: 'class'; readonly className: string; readonly count: number }
  | { readonly kind: 'extra'; readonly count: number }
  | { readonly kind: 'parked'; readonly count: number }

/** Chip metrics in points; the viewer's tokens (`SPACING.xs/sm`, `RADIUS.md`)
 *  have the same values — a spec in the viewer pins them. */
export const OCCUPANCY_CHIP_METRICS = {
  gap: 2,
  paddingX: 4,
  paddingY: 2,
  radius: 6,
  glyph: 13,
  fontSize: 12,
} as const

/** The chips of one strip: the busiest classes, the overflow, then the parked
 *  set. `counts` arrive highest first. Empty = draw nothing. */
export function occupancyChips(
  counts: readonly OccupancyClassCountLike[],
  parked: number,
): readonly OccupancyChip[] {
  const shown = counts.slice(0, MAX_OCCUPANCY_CHIPS)
  const extra = counts.length - shown.length
  const chips: OccupancyChip[] = shown.map((c) => ({
    kind: 'class',
    className: c.className,
    count: c.count,
  }))
  if (extra > 0) chips.push({ kind: 'extra', count: extra })
  if (parked > 0) chips.push({ kind: 'parked', count: parked })
  return chips
}
