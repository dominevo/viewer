/**
 * The camera card footer's one scale (planning#1197): 18 pt glyphs on 36 pt glass discs (the
 * disc is half glyph, `GlassButton`), a 44 pt hit through the button's own slop, the name over
 * a badge line, and the footer 44 -> 52 so the discs have their 8 pt of air.
 */
import { SPACING } from '../theme/tokens.js'

/** Diameter of the glass buttons in the card footer; the glyph is half of it (18). */
export const FOOTER_BUTTON_SIZE = 36
/** `GlassButton`'s slop on every side: 36 + 2 * 6 = 48, over the 44 pt floor. */
export const FOOTER_BUTTON_SLOP = 6
/** What the footer's hit area reaches: never under the 44 pt floor. */
export const FOOTER_HIT = FOOTER_BUTTON_SIZE + 2 * FOOTER_BUTTON_SLOP
/** The footer's own height: the disc and `SPACING.md` above and below. */
export const CARD_FOOTER_HEIGHT = FOOTER_BUTTON_SIZE + 2 * SPACING.md
