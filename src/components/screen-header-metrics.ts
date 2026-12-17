/**
 * The numbers of the ONE screen header, so no screen re-decides them.
 *
 * The bar itself (height, title, buttons) is `shell/ShellBar.tsx`; what stays here are the sizes
 * of the glass discs a picture's floating chrome draws (the wall's back chip) and the inset arithmetic of the on-demand player.
 */
import { SPACING } from '../theme/tokens.js'

/** Diameter of the back button and of every header action (same as the stream-chrome discs). */
export const HEADER_BUTTON_SIZE = 40

export const HEADER_PADDING_TOP = SPACING.sm
export const HEADER_PADDING_X = SPACING.xl
export const HEADER_PADDING_BOTTOM = SPACING.lg
