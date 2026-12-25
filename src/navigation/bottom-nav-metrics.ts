/**
 * How much window the bottom navigation bar takes, as plain numbers.
 *
 * The exact counterpart of `apps/shell-rail-metrics.ts`, and for the exact same
 * reason: a second surface now has to subtract this bar from the window before
 * it can size itself (the camera detail, when the operator asks for the bar to
 * stay visible over a single stream), and importing a `.tsx` component to read
 * a literal drags react-native into modules meant to stay pure.
 *
 * ## Why the bar is given an explicit height instead of growing to its content
 *
 * A metric that GUESSES the height of something laid out by padding is a
 * measurement nobody checks. `apps/shell-rail-metrics.ts` already says it: "two copies
 * of a rail width is how one surface ends up laying out against the other's
 * idea of it". So the bar renders at {@link BOTTOM_NAV_ROW_HEIGHT} + its bottom
 * padding, and this module reports the same expression — one number, drawn and
 * subtracted, and no way for the two to disagree.
 *
 * `insets.bottom` is a runtime value the caller already has and is NOT part of
 * the constant; {@link bottomNavPaddingBottom} is the one rule for turning it
 * into the padding under the icons (the home indicator on a modern iPhone, a
 * small constant on a device that has none).
 */

/**
 * Drawn height (pt) of the floating glass capsule — icon, label and its inner
 * padding — EXCLUDING the gap under it.
 *
 * 60 rather than "whatever the content comes to": the natural content is 45pt
 * (4 + 22 + 3 + ~12 + 4) plus the capsule's own 4pt padding either side, i.e.
 * 53, so this leaves slack for a larger text scale.
 */
export const BOTTOM_NAV_ROW_HEIGHT = 60

/** Glyph size (pt) of a bottom bar entry. The shell rail has its own, larger size (`SHELL_RAIL_ICON_SIZE`). */
export const BOTTOM_NAV_ICON_SIZE = 22

/** Label font size (pt) under a bottom bar glyph. */
export const BOTTOM_NAV_LABEL_SIZE = 10

/** Gap under the capsule when the device reports no bottom inset. */
export const BOTTOM_NAV_FALLBACK_INSET = 12

/** Gap (pt) between the capsule and the sides of the window. */
export const BOTTOM_NAV_SIDE_MARGIN = 12

/**
 * Widest the capsule gets (pt). On a large window it stays centred at this width instead of
 * stretching edge to edge, so the entries never grow past what a phone-sized capsule gives them.
 */
export const BOTTOM_NAV_MAX_WIDTH = 520

/**
 * From this many entries on a bar is drawn compact: closer to the sides of the window, less inner
 * padding, and a label size and slot widths fitted to the row (`bottom-nav-fit.ts`). A bar with
 * fewer entries is not touched by any of the numbers below. The capsule's height never changes.
 */
export const BOTTOM_NAV_COMPACT_ENTRIES = 6

export function bottomNavCompact(entries: number): boolean {
  return entries >= BOTTOM_NAV_COMPACT_ENTRIES
}

/** Gap (pt) between a compact capsule and the sides of the window. */
export const BOTTOM_NAV_COMPACT_SIDE_MARGIN = 4

/** Narrowest entry (pt) of a compact bar: a finger's width. */
export const BOTTOM_NAV_MIN_SLOT = 44

/**
 * Free width (pt) a compact entry keeps around its label, both sides together. The lit pill and the
 * ends of the capsule are round: at the height of the label the curve takes about 5 pt a side.
 */
export const BOTTOM_NAV_LABEL_AIR = 12

/** Smallest label (pt) a compact bar shrinks to; under it a label that does not fit ends in an ellipsis. */
export const BOTTOM_NAV_MIN_LABEL_SIZE = 9

/** Largest label (pt) that fits under the glyph in a compact capsule, whatever the system's text size. */
export const BOTTOM_NAV_MAX_LABEL_SIZE = 20

/**
 * The gap under the capsule: it floats just above the home indicator, so the
 * inset minus the indicator's own breathing room, never less than the fallback.
 * A negative or non-finite inset is not trusted.
 */
export function bottomNavPaddingBottom(insetBottom: number): number {
  return Number.isFinite(insetBottom) && insetBottom > 0
    ? Math.max(insetBottom - 8, BOTTOM_NAV_FALLBACK_INSET)
    : BOTTOM_NAV_FALLBACK_INSET
}

export interface BottomNavFootprintInput {
  /** Is the bar on screen at all? `fill` and the default single
   *  stream hide it. */
  readonly visible: boolean
  /** `useSafeAreaInsets().bottom`. */
  readonly insetBottom: number
}

/** Points the bar takes OUT of the window height (capsule + the gap under it). `0` when it is not shown. */
export function bottomNavFootprint({ visible, insetBottom }: BottomNavFootprintInput): number {
  if (!visible) return 0
  return BOTTOM_NAV_ROW_HEIGHT + bottomNavPaddingBottom(insetBottom)
}
