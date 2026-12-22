/**
 * progress-ring-model — the geometry and the announcement of `ProgressRing`, pure.
 *
 * The value goes through `lib/progress.ts`: `null` is UNKNOWN (a turning arc and no number), never 0.
 */
import { progressFrom, type Progress } from '../../lib/progress.js'

export interface RingGeometry {
  readonly radius: number
  readonly circumference: number
  readonly center: number
}

/** The circle that keeps its stroke inside the `size` box. */
export function ringGeometry(size: number, strokeWidth: number): RingGeometry {
  const radius = Math.max(0, (size - strokeWidth) / 2)
  return { radius, circumference: 2 * Math.PI * radius, center: size / 2 }
}

/** `0..1`, or `null` for unknown. A non-finite number is unknown too. */
export function ringProgress(value: number | null | undefined): Progress {
  return progressFrom(value)
}

/** The length of the drawn arc: none for an unknown value (the sweep is drawn instead) and for 0. */
export function ringArcLength(progress: Progress, circumference: number): number {
  return progress.kind === 'known' ? circumference * progress.fraction : 0
}

export interface RingAccessibilityValue {
  readonly min: number
  readonly max: number
  /** Absent when the value is unknown: the ring then announces no number. */
  readonly now?: number
}

export function ringAccessibilityValue(progress: Progress): RingAccessibilityValue {
  return progress.kind === 'known' ? { min: 0, max: 100, now: Math.round(progress.fraction * 100) } : { min: 0, max: 100 }
}
