/**
 * The camera card footer's one scale (planning#1197): every action lives in ONE tonal bar, the
 * family of the floating Filters / Clips bar — 40 tall, 18 pt glyphs, segments a 44 pt hit wide
 * with the slop lifting the height to 44 — and the footer holds the bar with `SPACING.md` of air.
 */
import { SPACING } from '../theme/tokens.js'

/** The action bar's height (the floating tools bar's 40). */
export const CARD_ACTION_BAR_HEIGHT = 40
/** One action's width: the 44 pt floor, so neighbours never share a hit. */
export const CARD_ACTION_WIDTH = 44
/** Slop above and below a segment: 40 + 2 * 2 = 44. */
export const CARD_ACTION_SLOP = 2
/** What an action's hit area reaches vertically: never under the 44 pt floor. */
export const CARD_ACTION_HIT = CARD_ACTION_BAR_HEIGHT + 2 * CARD_ACTION_SLOP
/** The glyph drawn in an action. */
export const CARD_ACTION_GLYPH = 18
/** The footer's own height: the bar and `SPACING.md` above and below. */
export const CARD_FOOTER_HEIGHT = CARD_ACTION_BAR_HEIGHT + 2 * SPACING.md

/**
 * The glass action bar's chrome (`GlassActionBar`), shared with the bar-fit arithmetic so a
 * shell header that draws two pills prices exactly what they add to their segments.
 * The pill's side padding, per side.
 */
export const GLASS_ACTION_BAR_PADDING = SPACING.sm
/** The glass surface's edge, both sides, rounded up (a hairline pair): wrong on the safe side. */
export const GLASS_BAR_EDGE = 2
/** A captioned segment's side padding, per side, and the gap between its glyph and its word. */
export const GLASS_CAPTIONED_PADDING = SPACING.md
export const GLASS_CAPTIONED_GAP = SPACING.sm
