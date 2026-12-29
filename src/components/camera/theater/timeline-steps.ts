/**
 * timeline-steps — how far one wheel notch or one arrow key moves the timeline in a browser (planning#1722).
 *
 * A step is a TIME, not a number of pixels: at the closest zoom one pixel is 1.8 s, so a second cannot be reached by
 * scrolling. A trackpad is not stepped at all: its small continuous deltas keep scrolling the list natively.
 *
 * Pure. `TimelineView` hands over the events, `use-timeline-scrub.ts` applies the target.
 */
import { atLiveEdge } from './live-edge.js'
import { clampZoomIndex } from './mock-data.js'
import { msPerPixel } from './timeline-geometry.js'

export const KEY_STEP_MS = 1_000
export const KEY_STEP_FAST_MS = 10_000

/** One notch per zoom level, widest first like `ZOOM_LEVELS`. `null`: what the browser would have scrolled. */
const NOTCH_MS: readonly (number | null)[] = [null, 900_000, 180_000, 30_000, 5_000, 1_000]

/** Chrome on Windows and Linux: 120 units of `wheelDelta` are one notch. */
const NOTCH_UNITS = 120
/** Chrome on macOS sends a mouse wheel as multiples of this, and a trackpad as whole pixels. */
const MAC_MOUSE_TICK_PX = 4.000244140625
/** Firefox counts lines, three to a notch; a notch scrolls about 100 px. */
const LINES_PER_NOTCH = 3
const NOTCH_PX = 100

const DELTA_PIXEL = 0
const DELTA_LINE = 1

export interface WheelReading {
  readonly deltaMode: number
  readonly deltaY: number
  /** Not in the standard; `null` in Firefox. */
  readonly wheelDeltaY: number | null
}

/** Positive is downwards, which is back in time. */
export interface WheelNotch {
  readonly notches: number
  /** What the browser would have scrolled. */
  readonly px: number
}

const awayFromZero = (value: number): number => Math.sign(value) * Math.max(1, Math.round(Math.abs(value)))

/** `null`: not a mouse wheel. A trackpad, or a wheel that turns without notches. */
export function readWheelNotch({ deltaMode, deltaY, wheelDeltaY }: WheelReading): WheelNotch | null {
  if (deltaY === 0) return null
  if (deltaMode !== DELTA_PIXEL) {
    const notches = deltaMode === DELTA_LINE ? awayFromZero(deltaY / LINES_PER_NOTCH) : Math.sign(deltaY)
    return { notches, px: notches * NOTCH_PX }
  }
  if (!Number.isInteger(deltaY) && Number.isInteger(deltaY / MAC_MOUSE_TICK_PX)) return { notches: Math.sign(deltaY), px: deltaY }
  if (wheelDeltaY === null || wheelDeltaY === 0 || wheelDeltaY % NOTCH_UNITS !== 0) return null
  // A macOS trackpad reports three units per pixel, so 40 px would pass for a notch.
  if (Math.abs(wheelDeltaY) === Math.abs(deltaY) * 3) return null
  return { notches: Math.sign(deltaY) * Math.abs(wheelDeltaY / NOTCH_UNITS), px: deltaY }
}

/** Media time of a notch, negative for the past. Never more than the browser would have scrolled. */
export function wheelStepMs(notch: WheelNotch, zoomIndex: number): number {
  const scrolledMs = Math.abs(notch.px) * msPerPixel(zoomIndex)
  const perNotch = NOTCH_MS[clampZoomIndex(zoomIndex)] ?? null
  const stepMs = perNotch === null ? scrolledMs : Math.min(scrolledMs, perNotch * Math.abs(notch.notches))
  return -Math.sign(notch.px) * stepMs
}

/** Not in the DOM types; Firefox has none. */
function wheelDeltaY(event: WheelEvent): number | null {
  const value: unknown = Reflect.get(event, 'wheelDeltaY')
  return typeof value === 'number' ? value : null
}

/** `null`: the browser's own. Control and the wheel is its zoom, and a pinch on a trackpad arrives the same way. */
export function wheelEventStepMs(event: WheelEvent, zoomIndex: number): number | null {
  if (event.ctrlKey || event.metaKey) return null
  // The mode first: Firefox answers in pixels once the delta has been read without it.
  const { deltaMode } = event
  const notch = readWheelNotch({ deltaMode, deltaY: event.deltaY, wheelDeltaY: wheelDeltaY(event) })
  return notch === null ? null : wheelStepMs(notch, zoomIndex)
}

export interface StepKey {
  readonly key: string
  readonly shiftKey: boolean
  readonly ctrlKey: boolean
  readonly altKey: boolean
  readonly metaKey: boolean
}

/** `null`: not our key. The list has the newest at the top, so up is forward like right. */
export function keyStepMs({ key, shiftKey, ctrlKey, altKey, metaKey }: StepKey): number | null {
  if (ctrlKey || altKey || metaKey) return null
  const step = shiftKey ? KEY_STEP_FAST_MS : KEY_STEP_MS
  if (key === 'ArrowRight' || key === 'ArrowUp') return step
  if (key === 'ArrowLeft' || key === 'ArrowDown') return -step
  return null
}

export interface TimelineStepInput {
  readonly fromMs: number
  readonly deltaMs: number
  /** The live edge. */
  readonly topMs: number
  readonly oldestMs: number
  readonly liveToleranceMs: number
}

export type TimelineStepTarget =
  | { readonly kind: 'epoch'; readonly epochMs: number }
  | { readonly kind: 'live' }

/** The first place outside the live band, with room for the edge to be read a moment later. */
const LIVE_BAND_MARGIN_MS = 1_000

/**
 * Where a step lands. The last seconds before now are the live edge, as for a drag: a step forward into them goes
 * live, and a step back out of them lands just past them, or no number of steps would ever leave live.
 */
export function timelineStepTarget({ fromMs, deltaMs, topMs, oldestMs, liveToleranceMs }: TimelineStepInput): TimelineStepTarget {
  const wanted = Math.round(fromMs + deltaMs)
  if (!atLiveEdge(topMs - wanted, liveToleranceMs)) return { kind: 'epoch', epochMs: Math.max(oldestMs, wanted) }
  if (deltaMs > 0) return { kind: 'live' }
  return { kind: 'epoch', epochMs: Math.max(oldestMs, topMs - liveToleranceMs - LIVE_BAND_MARGIN_MS) }
}
