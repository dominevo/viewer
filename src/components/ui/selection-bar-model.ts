/** Where `SelectionBar` floats and how much room it takes from the page under it, pure. */
import { SPACING } from '../../theme/tokens.js'
import { WIDE_TABLE_MIN_WIDTH } from './data-list-table-model.js'

export const MAX_SELECTION_ACTIONS = 4

/** What is reserved until the bar has been measured, a frame later: one button and its padding. */
export const SELECTION_BAR_MIN_HEIGHT = 68

/** Between the section bar (or the safe area) and the panel, and between the panel and the last row. */
const GAP = SPACING.md

export interface SelectionBarPlaceInput {
  /** What a section bar already covers (`useBottomNavInset`); 0 without one. */
  readonly navInset: number
  readonly safeBottom: number
  /** The panel's measured height. */
  readonly height: number
  readonly windowWidth: number
}

export interface SelectionBarPlace {
  /** From the page's lower edge to the panel. */
  readonly bottom: number
  /** The inset the page under it gets. */
  readonly reserved: number
  /** A large window: a panel at the right, not the width of the page. */
  readonly wide: boolean
}

export function selectionBarPlace({ navInset, safeBottom, height, windowWidth }: SelectionBarPlaceInput): SelectionBarPlace {
  // A section bar's inset already includes the safe area.
  const bottom = Math.max(navInset, safeBottom) + GAP
  return { bottom, reserved: bottom + height + GAP, wide: windowWidth >= WIDE_TABLE_MIN_WIDTH }
}

/** A bar without actions is not drawn, so none is not an error. */
export function checkSelectionActions<T>(actions: readonly T[], dev: boolean): readonly T[] {
  if (actions.length <= MAX_SELECTION_ACTIONS) return actions
  if (dev) throw new Error(`SelectionBar: at most ${String(MAX_SELECTION_ACTIONS)} actions, got ${String(actions.length)}`)
  return actions.slice(0, MAX_SELECTION_ACTIONS)
}
