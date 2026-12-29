/** Which kinds of activity a timeline draws. `camera-local-store.ts` holds the choice, per camera. */

export type TimelineBarKind = 'motion' | 'audio'

/**
 * The set of activity classes currently shown. Empty/all-on both mean "show
 * everything"; a partial set hides the deselected kinds in heatmap + rows.
 */
export type ActivityFilter = ReadonlySet<TimelineBarKind>

/** Every selectable activity class, in display order. */
export const ALL_BAR_KINDS: readonly TimelineBarKind[] = ['motion', 'audio']

/** True when the filter shows everything (empty set or all kinds selected). */
export function isFilterAll(filter: ActivityFilter): boolean {
  return filter.size === 0 || filter.size >= ALL_BAR_KINDS.length
}
