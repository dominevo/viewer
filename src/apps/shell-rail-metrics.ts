/**
 * How much window the shell rail takes, as plain numbers.
 *
 * Split out of `ShellRail.tsx` because OTHER surfaces have to subtract this
 * width from the window before they can size themselves (the camera detail's
 * column, the on-demand player's insets), and importing a `.tsx` component to
 * read a literal drags react-native into modules that are meant to stay pure.
 * The rail is the component; these are its metrics.
 *
 * `insets.left` is added on the device (the notch in landscape) and is NOT
 * part of the constant: it is a runtime value the caller already has.
 */

/**
 * The rail's width. ONE number, icon-only: a column beside the content has no
 * room for words, and it is the same on a tablet and on a desktop window.
 */
export const SHELL_RAIL_WIDTH = 48

export interface ShellRailFootprintInput {
  /** Is the rail on screen at all? A phone has none. */
  readonly visible: boolean
  /** `useSafeAreaInsets().left` — the rail widens by it, see `ShellRail`. */
  readonly insetLeft: number
}

/** Points the rail takes OUT of the window width. `0` when it is not shown. */
export function shellRailFootprint({ visible, insetLeft }: ShellRailFootprintInput): number {
  if (!visible) return 0
  return SHELL_RAIL_WIDTH + (Number.isFinite(insetLeft) && insetLeft > 0 ? insetLeft : 0)
}
