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
 *  set. `counts` arrive highest first. Empty = draw nothing.
 *
 *  `answered` is true only once the hub (or the stored range) has actually
 *  answered for this camera: an answered empty scene states "P 0" instead of
 *  drawing nothing. Not-yet-answered, or a hub without the capability, passes
 *  false and an empty scene stays empty. */
export function occupancyChips(
  counts: readonly OccupancyClassCountLike[],
  parked: number,
  answered = false,
): readonly OccupancyChip[] {
  const shown = counts.slice(0, MAX_OCCUPANCY_CHIPS)
  const extra = counts.length - shown.length
  const chips: OccupancyChip[] = shown.map((c) => ({
    kind: 'class',
    className: c.className,
    count: c.count,
  }))
  if (extra > 0) chips.push({ kind: 'extra', count: extra })
  if (parked > 0 || answered) chips.push({ kind: 'parked', count: parked })
  return chips
}

/**
 * Colour ROLES of the strip — keys of the viewer's `ColorTokens`, so each
 * renderer resolves them through its own token map (RN: `useTheme().colors`;
 * the embed wall: `THEME.dark`) and neither carries a colour of its own.
 * The chip wash is `background` at {@link OCCUPANCY_CHIP_ALPHA} (RN's `CC`).
 */
export const OCCUPANCY_CHIP_ROLES = {
  background: 'background',
  count: 'foreground',
  extra: 'foregroundMuted',
  parked: 'stationary',
} as const

/** 0xCC / 0xFF — the alpha the RN chip appends to `colors.background`. */
export const OCCUPANCY_CHIP_ALPHA = 0.8
