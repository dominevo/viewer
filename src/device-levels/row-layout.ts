/**
 * The Row's measured decisions, as pure functions over widths: where the state goes, which of its parts stay, and
 * whether the actions keep their words. The component measures; nothing here knows a pixel it was not given.
 */

/** Every row has this height, with or without actions. */
export const ROW_HEIGHT = 76
/** The name keeps at least this much beside the state; under it the state goes below the name. */
export const NAME_MIN_WIDTH = 72
/** A list this wide (itself, not the window) draws two columns. */
export const TWO_COLUMNS_MIN_WIDTH = 480

export function listColumns(width: number | null): 1 | 2 {
  return width !== null && width >= TWO_COLUMNS_MIN_WIDTH ? 2 : 1
}

/** `compact`: one line, 52 pt, for a list of one column (a phone). `regular`: two levels, 76 pt. */
export type RowDensity = 'compact' | 'regular'

/** The least a compact row is tall; it grows with the text size. */
export const ROW_HEIGHT_COMPACT = 52

/** One column draws compact rows, two draw regular ones; an unmeasured list has not decided (it draws neither). */
export function rowDensity(width: number | null): RowDensity | null {
  if (width === null) return null
  return listColumns(width) === 1 ? 'compact' : 'regular'
}

export interface Fittable {
  readonly width: number
  /** 0 = never dropped; a higher number drops first, ties from the end. */
  readonly priority: number
}

/** Which parts stay in `available`: the never-dropped ones always, the rest by priority while they fit. */
export function fitParts(parts: readonly Fittable[], available: number): readonly boolean[] {
  const shown = parts.map((p) => p.priority === 0)
  let used = parts.reduce((sum, p, i) => sum + (shown[i] === true ? p.width : 0), 0)
  const order = parts
    .map((p, index) => ({ p, index }))
    .filter(({ p }) => p.priority > 0)
    .sort((a, b) => a.p.priority - b.p.priority || a.index - b.index)
  for (const { p, index } of order) {
    if (used + p.width > available) break
    shown[index] = true
    used += p.width
  }
  return shown
}

/** The right side of a compact row holds this many buttons, */
export const COMPACT_SLOTS = 3
/** and a stepper takes the room of two. */
export const COMPACT_STEPPER_SLOTS = 2

/** A control of the Row with the hub's own priority: 0 is never dropped, a higher number drops first. */
export interface Prioritised {
  readonly priority: number
}

export interface CompactControls {
  readonly actions: readonly Prioritised[]
  readonly stepper: Prioritised | null
}

export interface CompactRight {
  /** Per action, in the hub's order: drawn or left to the device page. */
  readonly actions: readonly boolean[]
  readonly stepper: boolean
}

/**
 * What a compact row keeps at its right, decided by the priority the hub's Row design already carries and by
 * nothing else: the controls the hub never drops stay (the first {@link COMPACT_SLOTS} buttons at most), the
 * droppable ones stay while a slot is left. Today the hub keeps every button and lets the stepper go, so a light
 * draws its stepper and power, and a cover its three commands with the position left to the device page.
 */
export function compactRight(controls: CompactControls): CompactRight {
  const parts: readonly Fittable[] = [
    ...controls.actions.map((a) => ({ width: 1, priority: a.priority })),
    ...(controls.stepper === null ? [] : [{ width: COMPACT_STEPPER_SLOTS, priority: controls.stepper.priority }]),
  ]
  const shown = fitParts(parts, COMPACT_SLOTS)
  const kept = controls.actions.map((_, i) => shown[i] === true)
  const actions = kept.map((stays, i) => stays && kept.slice(0, i).filter(Boolean).length < COMPACT_SLOTS)
  return { actions, stepper: controls.stepper !== null && shown[controls.actions.length] === true }
}

export interface HeadMeasure {
  /** The width of the right column. */
  readonly available: number
  readonly nameWidth: number
  /** The widths of the state parts, each with its separator. */
  readonly parts: readonly Fittable[]
  readonly gap: number
}

export interface HeadLayout {
  readonly stateBelow: boolean
  readonly shown: readonly boolean[]
}

/**
 * State beside the name unless the name would get under {@link NAME_MIN_WIDTH} (or under its own width, when that is
 * shorter); then the state goes under it, with the whole column to itself. Optional parts drop either way.
 */
export function layoutHead(m: HeadMeasure): HeadLayout {
  const nameNeeds = Math.min(NAME_MIN_WIDTH, m.nameWidth)
  const beside = m.available - nameNeeds - m.gap
  const shownBeside = fitParts(m.parts, beside)
  const used = m.parts.reduce((sum, p, i) => sum + (shownBeside[i] === true ? p.width : 0), 0)
  if (used <= beside) return { stateBelow: false, shown: shownBeside }
  return { stateBelow: true, shown: fitParts(m.parts, m.available) }
}

/** Words stay while the widest button fits the equal share of `slots` (buttons and stepper); one row decides for all. */
export function showsLabels(available: number, natural: readonly number[], gap: number, slots: number = natural.length): boolean {
  if (natural.length === 0) return true
  const share = (available - gap * (slots - 1)) / slots
  return Math.max(...natural) <= share
}
