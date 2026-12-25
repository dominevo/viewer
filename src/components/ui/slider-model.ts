/** The arithmetic of a slider: a place on the track to a value of its grid, and back. */
export interface SliderRange {
  readonly min: number
  readonly max: number
  readonly step: number
}

/** Decimals of a step (`0.5` has one), so a snapped value never reads 20.099999. */
function decimalsOf(step: number): number {
  const text = String(step)
  const dot = text.indexOf('.')
  return dot < 0 ? 0 : text.length - dot - 1
}

/** The nearest value of the grid that starts at `min`, inside the range. */
export function snapValue(value: number, { min, max, step }: SliderRange): number {
  if (max <= min) return min
  const on = step > 0 ? min + Math.round((value - min) / step) * step : value
  const places = Math.max(decimalsOf(step), decimalsOf(min))
  return Number(Math.min(max, Math.max(min, on)).toFixed(places))
}

export function valueAt(fraction: number, range: SliderRange): number {
  return snapValue(range.min + Math.min(1, Math.max(0, fraction)) * (range.max - range.min), range)
}

export function fractionOf(value: number, { min, max }: SliderRange): number {
  return max <= min ? 0 : Math.min(1, Math.max(0, (value - min) / (max - min)))
}

/** How far a finger goes before it is known what it means. */
const SLOP = 8

/** What a finger that went `dx`, `dy` from where it was put down is doing; `null` = nothing yet (a tap, a rest). */
export function gestureOf(dx: number, dy: number): 'slide' | 'scroll' | null {
  const across = Math.abs(dx)
  const along = Math.abs(dy)
  if (Math.max(across, along) < SLOP) return null
  return across > along ? 'slide' : 'scroll'
}
