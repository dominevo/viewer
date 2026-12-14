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
import { BOTTOM_NAV_ICON_SIZE, BOTTOM_NAV_LABEL_SIZE } from '../navigation/bottom-nav-metrics.js'

/**
 * The collapsed rail's width: an icon with its label underneath, the way an entry of the floating
 * bottom bar is drawn. The same on a tablet and on a desktop window.
 */
export const SHELL_RAIL_WIDTH = 72

/** The expanded rail's width: icon and name in one row. It PUSHES the content. */
export const SHELL_RAIL_EXPANDED_WIDTH = 260

/** Glyph and label sizes are the bottom bar's, so the two surfaces read as one family. */
export const SHELL_RAIL_ICON_SIZE = BOTTOM_NAV_ICON_SIZE
export const SHELL_RAIL_LABEL_SIZE = BOTTOM_NAV_LABEL_SIZE

export interface ShellRailFootprintInput {
  /** Is the rail on screen at all? A phone has none. */
  readonly visible: boolean
  /** `useSafeAreaInsets().left` — the rail widens by it, see `ShellRail`. */
  readonly insetLeft: number
  /** The operator opened the rail to show names. Absent = collapsed. */
  readonly expanded?: boolean
}

/** The rail's own width, without the safe-area inset. */
export function shellRailWidth(expanded: boolean | undefined): number {
  return expanded === true ? SHELL_RAIL_EXPANDED_WIDTH : SHELL_RAIL_WIDTH
}

/** Points the rail takes OUT of the window width. `0` when it is not shown. */
export function shellRailFootprint({ visible, insetLeft, expanded }: ShellRailFootprintInput): number {
  if (!visible) return 0
  return shellRailWidth(expanded) + (Number.isFinite(insetLeft) && insetLeft > 0 ? insetLeft : 0)
}
