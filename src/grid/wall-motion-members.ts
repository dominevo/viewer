/**
 * wall-motion-members — the Motion grid's membership, kept STABLE.
 *
 * The Motion wall is every camera whose motion started within
 * {@link MOTION_WINDOW_MS} — no count cap. `recency` ranks them, which is right
 * for a first answer but wrong for a wall on screen: the order flips as motion
 * arrives and the tiles would swap under the operator. Once a Motion grid is
 * showing, its members keep their place; a camera that moves for the first time
 * in the window is appended (newest first), and one whose last motion is older
 * than the window leaves. Pure: ids, timestamps and a clock in, ids out.
 */
import type { MotionRecency } from '../data/motion-recency.js'

/** A camera is on the Motion wall while its last motion start is this recent. */
export const MOTION_WINDOW_MS = 5 * 60_000

/** How often the Wall re-reads the clock to let cameras leave the Motion wall. */
export const MOTION_WINDOW_TICK_MS = 15_000

/**
 * @param previous  the members now on screen, in tile order (empty on first use)
 * @param recency   device id -> ms epoch of the last motion start
 * @param known     the ids that still exist (a removed camera leaves the set)
 * @param now       ms epoch of the clock
 * @returns         `previous` itself when nothing changed (a stable identity)
 */
export function stabilizeMotionMembers(
  previous: readonly number[],
  recency: MotionRecency,
  known: ReadonlySet<number>,
  now: number,
): readonly number[] {
  const at = (id: number): number => recency.get(id) ?? 0
  const recent = (id: number): boolean => known.has(id) && now - at(id) <= MOTION_WINDOW_MS
  const kept = previous.filter(recent)
  const present = new Set(kept)
  // `.sort()` on a fresh array, NOT `toSorted` — Hermes does not implement it.
  const arrivals = [...recency.keys()]
    .filter((id) => recent(id) && !present.has(id))
    .sort((a, b) => at(b) - at(a) || a - b)
  const next = [...kept, ...arrivals]
  const unchanged = next.length === previous.length && next.every((id, i) => id === previous[i])
  return unchanged ? previous : next
}
