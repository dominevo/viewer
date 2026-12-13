/**
 * wall-motion-members — the Motion grid's membership, kept STABLE.
 *
 * `buildWallGrids` ranks cameras by recency, which is right for a first
 * answer but wrong for a wall on screen: the order flips as motion arrives and
 * the tiles would swap under the operator. Once a Motion grid is showing, its
 * members only change when a camera that is NOT a member starts new motion:
 * it takes a free slot, or the slot of the least recent member when the set is
 * full. Existing tiles never move. Pure: ids and timestamps in, ids out.
 */
import type { MotionRecency } from '../data/motion-recency.js'

/**
 * @param previous  the members now on screen, in tile order (empty on first use)
 * @param recency   device id -> ms epoch of the last motion start
 * @param known     the ids that still exist (a removed camera leaves the set)
 * @param capacity  the live budget
 */
export function stabilizeMotionMembers(
  previous: readonly number[],
  recency: MotionRecency,
  known: ReadonlySet<number>,
  capacity: number,
): readonly number[] {
  const cap = Math.max(0, capacity)
  const at = (id: number): number => recency.get(id) ?? 0
  // `.sort()` on a fresh array, NOT `toSorted` — Hermes does not implement it.
  const ranked = [...recency.keys()]
    .filter((id) => known.has(id))
    .sort((a, b) => at(b) - at(a) || a - b)
    .slice(0, cap)
  const kept = previous.filter((id) => known.has(id)).slice(0, cap)
  if (kept.length === 0) return ranked
  const members = [...kept]
  const present = new Set(members)
  // Newest arrival first; each takes a free slot or the least recent member's.
  for (const id of ranked) {
    if (present.has(id)) continue
    if (members.length < cap) {
      members.push(id)
    } else {
      let victim = 0
      for (let i = 1; i < members.length; i += 1) {
        if (at(members[i] ?? 0) < at(members[victim] ?? 0)) victim = i
      }
      present.delete(members[victim] ?? -1)
      members[victim] = id
    }
    present.add(id)
  }
  return members
}
