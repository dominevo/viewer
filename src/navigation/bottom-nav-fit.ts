/**
 * bottom-nav-fit — how six entries share the row of a bottom bar (planning#1518), as plain numbers.
 *
 * Six equal slots on a 320 pt phone are 50 pt each, and one long label ("Impostazioni") needs more
 * than that at the bar's usual size. Shrinking every label until the longest fits an equal slot ends
 * under 8 pt, and leaves no room at all for a person's larger text. So the slots stay equal while every
 * label fits its share, and a label that needs more takes it from the entries that have some to
 * spare; only when the row itself is full does the size of ALL labels stop growing, then shrink.
 * One size for the whole bar, always.
 */
import { BOTTOM_NAV_LABEL_AIR, BOTTOM_NAV_LABEL_SIZE, BOTTOM_NAV_MAX_LABEL_SIZE, BOTTOM_NAV_MIN_LABEL_SIZE, BOTTOM_NAV_MIN_SLOT } from './bottom-nav-metrics.js'
import type { TabPillTarget } from './tab-pill.js'

/** Font sizes are tried in steps of this many points. */
const STEP = 0.1

export interface BottomNavFitInput {
  /** Width of the entries row inside the capsule; 0 before it is measured. */
  readonly rowWidth: number
  /** Width of each label drawn at `BOTTOM_NAV_LABEL_SIZE`, unscaled; `undefined` while not measured. */
  readonly labelWidths: readonly (number | undefined)[]
  /** The system's text size (1 = normal). */
  readonly fontScale: number
}

export interface BottomNavFit {
  /** Font size of every label of the bar, the person's text size included. */
  readonly labelSize: number
  /** Width of each entry, in order; they add up to the row. */
  readonly slots: readonly number[]
}

const total = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0)

/** `null` until everything is measured. */
export function fitBottomNav({ rowWidth, labelWidths, fontScale }: BottomNavFitInput): BottomNavFit | null {
  const widths = labelWidths.filter((width): width is number => width !== undefined)
  if (!(rowWidth > 0) || widths.length === 0 || widths.length !== labelWidths.length) return null
  const minSlot = Math.min(BOTTOM_NAV_MIN_SLOT, rowWidth / widths.length)
  const needs = (size: number): readonly number[] => widths.map((width) => Math.max(minSlot, (width * size) / BOTTOM_NAV_LABEL_SIZE + BOTTOM_NAV_LABEL_AIR))
  const wanted = Math.min(BOTTOM_NAV_LABEL_SIZE * (fontScale > 0 ? fontScale : 1), BOTTOM_NAV_MAX_LABEL_SIZE)
  const smallest = Math.min(wanted, BOTTOM_NAV_MIN_LABEL_SIZE)
  const steps = Math.ceil((wanted - smallest) / STEP)
  const sizes = Array.from({ length: steps }, (_, i) => wanted - i * STEP)
  const labelSize = sizes.find((size) => total(needs(size)) <= rowWidth) ?? smallest
  return { labelSize, slots: shareRow(rowWidth, needs(labelSize)) }
}

/** Equal shares, except for an entry that needs more than one: it gets what it needs, the rest share what is left. */
function shareRow(rowWidth: number, needs: readonly number[]): readonly number[] {
  const needed = total(needs)
  // Even the smallest size does not fit: everyone gives up the same part, and the labels end in an ellipsis.
  if (needed >= rowWidth) return needs.map((need) => (need * rowWidth) / needed)
  let share = rowWidth / needs.length
  // Each pass can only lower the share, so an entry that asked for more keeps asking: at most one pass per entry.
  for (let pass = 0; pass < needs.length; pass += 1) {
    const greedy = needs.filter((need) => need > share)
    share = (rowWidth - total(greedy)) / (needs.length - greedy.length)
  }
  return needs.map((need) => Math.max(need, share))
}

/** Where the lit pill sits over slots of different widths: the counterpart of `tabPillTarget`. */
export function slotPillTarget(index: number, slots: readonly number[]): TabPillTarget {
  const width = slots[index]
  if (width === undefined) return { index: -1, x: 0, width: 0, visible: false }
  return { index, x: total(slots.slice(0, index)), width, visible: true }
}
