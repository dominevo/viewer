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

/**
 * The tiles that play live, in the order they were given the slot (oldest
 * first). Everything else on the wall is held as a poster.
 *
 * `reconcileLive` keeps what already plays when the wall's members change (a
 * live tile is never taken away because another camera appeared), drops the
 * ones that left, and fills the free slots from the wall in its own order.
 */
export function reconcileLive(
  previous: readonly number[],
  wallIds: readonly number[],
  budget: number,
): readonly number[] {
  const cap = Math.max(0, budget)
  const onWall = new Set(wallIds)
  const live = previous.filter((id) => onWall.has(id)).slice(0, cap)
  const has = new Set(live)
  for (const id of wallIds) {
    if (live.length >= cap) break
    if (!has.has(id)) {
      live.push(id)
      has.add(id)
    }
  }
  return live
}

/**
 * Tapping a poster makes it live: it takes the slot of the tile that has been
 * live the longest, which goes back to a poster. A tile already live is left
 * alone.
 */
export function swapLive(live: readonly number[], id: number, budget: number): readonly number[] {
  if (live.includes(id)) return live
  const cap = Math.max(0, budget)
  if (cap === 0) return live
  const kept = live.length >= cap ? live.slice(live.length - cap + 1) : live
  return [...kept, id]
}

/** The wall's tiles held as posters: on the wall, not live. */
export function heldAsPosters(wallIds: readonly number[], live: readonly number[]): ReadonlySet<number> {
  const playing = new Set(live)
  return new Set(wallIds.filter((id) => !playing.has(id)))
}
