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
