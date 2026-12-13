/**
 * wall-stream-budget — how many tiles of the Wall play live (planning#1199).
 *
 * A wall of thirty cameras cannot hold thirty peers. The budget is 6 on a
 * phone, 9 on a tablet and 12 on a desktop; beyond it a tile is a poster, and
 * tapping one makes it live. The budget is also how many cameras the Motion
 * grid carries.
 *
 * Pure — widths in CSS points, no I/O.
 */

/** Live tiles on a phone-width window. */
export const LIVE_BUDGET_PHONE = 6
/** … on a tablet-width window. */
export const LIVE_BUDGET_TABLET = 9
/** … on a desktop-width window. */
export const LIVE_BUDGET_DESKTOP = 12

/** The widths where the budget steps up (points). */
export const TABLET_MIN_WIDTH = 600
export const DESKTOP_MIN_WIDTH = 1024

/** The live-tile budget of a window `width` points wide. */
export function wallLiveBudget(width: number): number {
  if (width >= DESKTOP_MIN_WIDTH) return LIVE_BUDGET_DESKTOP
  if (width >= TABLET_MIN_WIDTH) return LIVE_BUDGET_TABLET
  return LIVE_BUDGET_PHONE
}
