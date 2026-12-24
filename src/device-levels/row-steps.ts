/** A stepper's number as text, and where its minus and plus go: shared by the design's slider and the tile's units. */

/** A number as the hub's unit wants it: `60%`, `21.5°C`, `3.2 kWh`. */
export function numberText(value: number, unit: string, precision: number | null = null): string {
  const digits = precision === null ? String(Number(value.toFixed(1))) : value.toFixed(precision)
  if (unit === '') return digits
  return unit.startsWith('%') || unit.startsWith('°') ? `${digits}${unit}` : `${digits} ${unit}`
}

export interface StepRange {
  readonly value: number
  readonly min: number
  readonly max: number
  /** The grid a target lands on. */
  readonly step: number
  /** What one tap moves. */
  readonly move: number
}

export interface StepTargets {
  readonly minusTo: number | null
  readonly plusTo: number | null
}

function clampStep(value: number, { min, max, step }: StepRange): number {
  const stepped = Math.round((value - min) / step) * step + min
  return Math.min(max, Math.max(min, Number(stepped.toFixed(4))))
}

/** `null` = the stepper is at that end. */
export function stepTargets(range: StepRange): StepTargets {
  const { value, min, max, move } = range
  return {
    minusTo: value <= min ? null : clampStep(value - move, range),
    plusTo: value >= max ? null : clampStep(value + move, range),
  }
}
