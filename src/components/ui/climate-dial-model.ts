/** The geometry of the round dial (the hub's web dial, D1275): an arc of 270 degrees open at the bottom, and where a finger is on it. */
import type { SliderRange } from './slider-model.js'

export const DIAL = { size: 150, center: 75, radius: 58, startDeg: 135, sweepDeg: 270 } as const

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

/** A value as a 0..1 part of the arc. */
export const partOfArc = (value: number, { min, max }: Pick<SliderRange, 'min' | 'max'>): number => (max > min ? clamp((value - min) / (max - min), 0, 1) : 0)

export function pointAt(part: number): { readonly x: number; readonly y: number } {
  const angle = ((DIAL.startDeg + part * DIAL.sweepDeg) * Math.PI) / 180
  return { x: DIAL.center + DIAL.radius * Math.cos(angle), y: DIAL.center + DIAL.radius * Math.sin(angle) }
}

/** The arc between two parts, in either order; `null` = there is no length to draw. */
export function arcPath(a: number, b: number): string | null {
  const [from, to] = [Math.min(a, b), Math.max(a, b)]
  if (to - from < 1e-6) return null
  const [start, end] = [pointAt(from), pointAt(to)]
  const large = (to - from) * DIAL.sweepDeg > 180 ? 1 : 0
  return `M ${start.x} ${start.y} A ${DIAL.radius} ${DIAL.radius} 0 ${large} 1 ${end.x} ${end.y}`
}

/** The value under a finger at (x, y) of the drawing; in the gap at the bottom, the nearer end. */
export function valueUnder(x: number, y: number, { min, max, step }: SliderRange): number {
  const degrees = (Math.atan2(y - DIAL.center, x - DIAL.center) * 180) / Math.PI
  const turned = (degrees - DIAL.startDeg + 720) % 360
  const part = turned > DIAL.sweepDeg ? (turned > (360 + DIAL.sweepDeg) / 2 ? 0 : 1) : turned / DIAL.sweepDeg
  return onScale(min + part * (max - min), { min, max, step })
}

export const onScale = (value: number, { min, max, step }: SliderRange): number => clamp(Number((Math.round(value / step) * step).toFixed(2)), min, max)

/** Which of the handles the finger went down on; `null` = none, and the page scrolls. */
export function handleUnder(x: number, y: number, parts: readonly number[], reach: number): number | null {
  const far = parts.map((part) => Math.hypot(pointAt(part).x - x, pointAt(part).y - y))
  const nearest = Math.min(...far)
  return parts.length === 0 || nearest > reach ? null : far.indexOf(nearest)
}

/** The two ends after one of them moved: never past the other, one step apart. */
export function bandWith(band: SliderRange & { readonly low: number; readonly high: number }, end: 'low' | 'high', value: number): { readonly low: number; readonly high: number } {
  const { min, max, step } = band
  return end === 'low' ? { low: clamp(value, min, Math.max(min, band.high - step)), high: band.high } : { low: band.low, high: clamp(value, Math.min(max, band.low + step), max) }
}

export interface DialDrawing {
  /** The one coloured part, from the room to the target or between the two ends. */
  readonly stretch: string | null
  /** The stretch is an outline: the device waits. */
  readonly hollow: boolean
  /** A thin line along the whole track, for a mode that moves towards no temperature. */
  readonly line: boolean
  /** The marker of the room, as a part of the arc. */
  readonly room: number | null
}

export interface DialInput {
  /** `ring` = a mode that moves towards no temperature; not `works` = the device waits. */
  readonly part: { readonly current: number | null; readonly dial: 'stretch' | 'ring'; readonly works: boolean }
  readonly scale: SliderRange | null
  readonly aim: number | null
  readonly ends: { readonly low: number; readonly high: number } | null
  /** The device has a colour now: it is on, and can be reached. */
  readonly coloured: boolean
}

export function dialDrawing({ part, scale, aim, ends, coloured }: DialInput): DialDrawing {
  const [from, to] = ends === null ? [part.current, aim] : [ends.low, ends.high]
  const moves = coloured && part.dial === 'stretch' && scale !== null && from !== null && to !== null
  const stretch = moves ? arcPath(partOfArc(from, scale), partOfArc(to, scale)) : null
  return { stretch, hollow: stretch !== null && !part.works, line: coloured && part.dial === 'ring', room: scale === null || part.current === null ? null : partOfArc(part.current, scale) }
}
