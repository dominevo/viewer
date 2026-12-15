/**
 * compact-timeline — the numbers and the one decision behind the Wall's compact
 * timeline (planning#1260).
 *
 * Compact is the same timeline body (the list that scrolls through time under
 * the playhead) with its chrome folded into ONE bar and its rows made dense.
 * Everything that differs between the two shapes is derived from the single
 * `compact` flag here, so a control cannot be removed in one place and left in
 * another.
 */
import { CONTROL, SPACING } from '../../../theme/tokens.js'

/** The compact control bar's height (pt). */
export const COMPACT_BAR_HEIGHT = 40
/** A control inside it; the hit area is lifted to the 44pt floor with slop. */
export const COMPACT_CONTROL_HEIGHT = CONTROL.sm
/** A list row: kind dot, time, what was seen, camera. */
export const COMPACT_ROW_HEIGHT = 30

/** The controls the compact bar holds, left to right. */
export type CompactBarControl = 'play' | 'live' | 'day' | 'zoom' | 'filters' | 'clips'

export const COMPACT_BAR_CONTROLS: readonly CompactBarControl[] = ['play', 'live', 'day', 'zoom', 'filters', 'clips']

/** What the timeline chrome carries in each shape — one table, read by the view and pinned by a spec. */
export interface TimelineChrome {
  /** The big transport band (play, jog, rate, record, training collect). */
  readonly transportBand: boolean
  /** The single compact bar. */
  readonly compactBar: boolean
  /** The floating tools bar over the list. */
  readonly floatingTools: boolean
  /** The icons over the activity lanes. */
  readonly laneHeader: boolean
  /** The send-frame-to-training control (a part of the transport band). */
  readonly trainingCollect: boolean
}

export function timelineChromeFor(compact: boolean): TimelineChrome {
  return compact
    ? { transportBand: false, compactBar: true, floatingTools: false, laneHeader: false, trainingCollect: false }
    : { transportBand: true, compactBar: false, floatingTools: true, laneHeader: true, trainingCollect: true }
}

/** Room the list reserves above its first row: the lane header in full, a hairline of air in compact. */
export function compactTopInset(): number {
  return SPACING.xs
}

/** Room below the last row: no floating bar to clear in compact. */
export function compactBottomInset(): number {
  return SPACING.sm
}

/** The card height of a compact row (0 until the width is measured, like `clusterCardHeight`). */
export function compactCardHeight(cardWidth: number): number {
  return cardWidth <= 0 ? 0 : COMPACT_ROW_HEIGHT
}
