/**
 * control-toolbar-fit — how a control toolbar compacts, in steps, for the
 * length its axis has. Every button stays visible and reachable; there is no
 * overflow menu (the single-camera header's rule, `timeline-toolbar-fit`).
 *
 * The rule, pure so it is asserted by value. Start at step 0 and, while the
 * bar does not fit the available length, apply the next of {@link FIT_STEPS}
 * cumulatively, stopping at the first that fits:
 *
 *   1. `tight` — the gap between buttons goes to 0;
 *   2. `small` — every button goes from 34 to 30 pt.
 *
 * If even the last step does not fit, the bar SCROLLS along its axis
 * (`scroll: true`): reachable, never clipped, never an overflow menu.
 */
import { SPACING } from '../../theme/tokens.js'

export const CONTROL_SIZE = 34
export const CONTROL_SIZE_SMALL = 30
export const CONTROL_GAP = SPACING.xs
export const CONTROL_GAP_TIGHT = 0
/** A text badge beside an icon (quality tier, layout, audio count). */
export const BADGE_EXTRA = 11
/** A divider: 1 pt line plus its margins. */
export const SEPARATOR_LENGTH = 5
/** The bar's own padding along its axis, both ends together. */
export const BAR_PADDING = SPACING.md * 2

export type FitStep = 'tight' | 'small'
export const FIT_STEPS: readonly FitStep[] = ['tight', 'small']

export interface ControlSet {
  /** Buttons drawn, back and hide included. */
  readonly buttons: number
  /** How many of them carry a text badge. */
  readonly badges: number
  /** Dividers drawn between groups. */
  readonly separators: number
}

export interface ControlFitInput extends ControlSet {
  /** Length the bar may occupy along its axis, or `null` before first layout. */
  readonly available: number | null
}

export interface ControlFit {
  readonly size: number
  readonly gap: number
  /** The steps applied, in order. Empty = today's look. */
  readonly steps: readonly FitStep[]
  /** Nothing fits even at the last step: the bar scrolls along its axis. */
  readonly scroll: boolean
}

/** Length the bar needs at a given size and gap. */
export function requiredLength(input: ControlSet, size: number, gap: number): number {
  const items = input.buttons + input.separators
  return (
    BAR_PADDING +
    input.buttons * size +
    input.badges * BADGE_EXTRA +
    input.separators * SEPARATOR_LENGTH +
    Math.max(0, items - 1) * gap
  )
}

export function fitControlToolbar(input: ControlFitInput): ControlFit {
  const base: ControlFit = { size: CONTROL_SIZE, gap: CONTROL_GAP, steps: [], scroll: false }
  if (input.available === null) return base
  let size = CONTROL_SIZE
  let gap: number = CONTROL_GAP
  const steps: FitStep[] = []
  if (requiredLength(input, size, gap) <= input.available) return base
  for (const step of FIT_STEPS) {
    if (step === 'tight') gap = CONTROL_GAP_TIGHT
    else size = CONTROL_SIZE_SMALL
    steps.push(step)
    if (requiredLength(input, size, gap) <= input.available) return { size, gap, steps, scroll: false }
  }
  return { size, gap, steps, scroll: true }
}
