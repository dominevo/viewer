/**
 * The camera card's action scale (its numbers are the `GLASS_BAR` tokens, planning#1302) (planning#1197):
 * every action lives in ONE tonal bar, the family of the floating Filters / Clips bar — 40 tall,
 * 18 pt glyphs, segments a 44 pt hit wide with the slop lifting the height to 44. The bar itself sits
 * on the thumbnail (planning#1355); the footer height is still kept equal to the bar plus
 * `SPACING.md` of air, so the card's height is unchanged by the move.
 */
import { GLASS_BAR, SPACING } from '../theme/tokens.js'

/** The action bar's height (the floating tools bar's 40). */
export const CARD_ACTION_BAR_HEIGHT = GLASS_BAR.height
/** One action's width: the 44 pt floor, so neighbours never share a hit. */
export const CARD_ACTION_WIDTH = GLASS_BAR.segment
/** Slop above and below a segment: 40 + 2 * 2 = 44. */
export const CARD_ACTION_SLOP = GLASS_BAR.slop
/** What an action's hit area reaches vertically: never under the 44 pt floor. */
export const CARD_ACTION_HIT = CARD_ACTION_BAR_HEIGHT + 2 * CARD_ACTION_SLOP
/** The glyph drawn in an action. */
export const CARD_ACTION_GLYPH = GLASS_BAR.glyph
/** The footer's own height: the bar and `SPACING.md` above and below. */
export const CARD_FOOTER_HEIGHT = CARD_ACTION_BAR_HEIGHT + 2 * SPACING.md

/** The action pill's width: three segments, its side padding and the glass edge. */
export const CARD_ACTION_PILL_WIDTH = 3 * CARD_ACTION_WIDTH + 2 * GLASS_BAR.padX + GLASS_BAR.edge
/** The inset of every chip pinned to the picture's corners. */
export const CARD_PICTURE_INSET = SPACING.sm
/** The refresh-in-flight chip's side. */
export const CARD_REFRESH_CHIP_SIZE = 24
/** The gap between the chips of the top-left row. */
export const CARD_TOP_LEFT_GAP = 4
/** An ESTIMATE of the stale chip with a three-character age ("59m"): clock + age + padding. */
export const CARD_STALE_CHIP_FULL_ESTIMATE = 52
/** The top-left row at its widest: refresh chip + gap + the full stale chip. */
export const CARD_TOP_LEFT_FULL_WIDTH =
  CARD_REFRESH_CHIP_SIZE + CARD_TOP_LEFT_GAP + CARD_STALE_CHIP_FULL_ESTIMATE

/**
 * Whether the stale chip must drop its age and show only the clock: true when the card's measured
 * width leaves less room left of the action pill than the full top-left row needs. Unmeasured
 * (`null`) keeps the full chip. With the current tokens (inset 4, pill 142, gap 4, row 80) the
 * cutoff is a card narrower than 234 pt.
 */
export function staleChipCompact(cardWidth: number | null): boolean {
  if (cardWidth === null) return false
  const free = cardWidth - 2 * CARD_PICTURE_INSET - CARD_ACTION_PILL_WIDTH - SPACING.sm
  return free < CARD_TOP_LEFT_FULL_WIDTH
}

/**
 * The glass action bar's chrome (`GlassActionBar`), shared with the bar-fit arithmetic so a
 * shell header that draws two pills prices exactly what they add to their segments.
 * The pill's side padding, per side.
 */
export const GLASS_ACTION_BAR_PADDING = GLASS_BAR.padX
/** The glass surface's edge, both sides, rounded up (a hairline pair): wrong on the safe side. */
export const GLASS_BAR_EDGE = GLASS_BAR.edge
/** A captioned segment's side padding, per side, and the gap between its glyph and its word. */
export const GLASS_CAPTIONED_PADDING = GLASS_BAR.caption.padX
export const GLASS_CAPTIONED_GAP = GLASS_BAR.caption.gap
