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
 * The collapsed rail's width: icons only (the app name is the accessibility label). The same on a
 * tablet and on a desktop window.
 */
export const SHELL_RAIL_WIDTH = 72

/** The expanded rail's width: icon and name in one row. It PUSHES the content. */
export const SHELL_RAIL_EXPANDED_WIDTH = 260

/** Glyph size (pt) of a rail entry, collapsed and expanded (operator, planning#1127). The bottom bar keeps its own 22. */
export const SHELL_RAIL_ICON_SIZE = 28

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
