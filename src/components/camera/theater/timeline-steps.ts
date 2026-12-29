/**
 * timeline-steps — how far one wheel notch or one arrow key moves the timeline in a browser (planning#1722).
 *
 * A step is a TIME, not a number of pixels: at the closest zoom one pixel is 0.9 s and at the next 1.8 s, so a
 * chosen second cannot be reached by scrolling. A trackpad is not stepped at all: its small continuous deltas keep scrolling the list natively.
 *
 * Pure. `TimelineView` hands over the events, `use-timeline-scrub.ts` applies the target.
 */
import { atLiveEdge } from './live-edge.js'
import { clampZoomIndex } from '../../../timeline/zoom-levels.js'
import { msPerPixel } from '../../../timeline/timeline-geometry.js'

export const KEY_STEP_MS = 1_000
export const KEY_STEP_FAST_MS = 10_000

/**
 * The fine step: a notch turned slowly (`wheel-roll.ts`). One per zoom level, widest first like `ZOOM_LEVELS`.
 * `null`: what the browser would have scrolled.
 */
const NOTCH_MS: readonly (number | null)[] = [null, 900_000, 180_000, 30_000, 5_000, 1_000]

/** Chrome and Edge on Windows and Linux: 120 units of `wheelDelta` are one notch, divided by the page's zoom. */
const NOTCH_UNITS = 120
/** A mouse wheel on macOS turns in multiples of this; a trackpad moves by whole pixels. */
const MAC_MOUSE_TICK_PX = 4.000244140625
/** One tick differs from four whole pixels by six times this. */
const MAC_TICK_TOLERANCE = 0.00001
/** What every browser says of a trackpad's pixels where the system gives it no notches. */
const TRACKPAD_UNITS_PER_PX = 3
/** Firefox counts a mouse wheel in lines, three to a notch; a notch scrolls about 100 px. */
const LINES_PER_NOTCH = 3
const NOTCH_PX = 100

const DELTA_PIXEL = 0
const DELTA_LINE = 1

export interface WheelReading {
  readonly deltaMode: number
  readonly deltaY: number
  /** Not in the standard; `null` where a browser has none. */
  readonly wheelDeltaY: number | null
  /** The browser's own zoom of the page, 1 = 100%. */
  readonly pageZoom: number
  readonly pixelRatio: number
}

/** Positive is downwards, which is back in time. */
export interface WheelNotch {
  readonly notches: number
  /** What the browser would have scrolled. */
  readonly px: number
}

const awayFromZero = (value: number): number => Math.sign(value) * Math.max(1, Math.round(Math.abs(value)))

function isMacMouse(deltaY: number, pixelRatio: number): boolean {
  // The page's zoom divides the pixels, and the pixel ratio holds it exactly.
  const ticks = (Math.abs(deltaY) * pixelRatio) / MAC_MOUSE_TICK_PX
  return ticks > 0.5 && Math.abs(ticks - Math.round(ticks)) < MAC_TICK_TOLERANCE
}

/** `null`: not a mouse wheel. A trackpad, or a wheel that turns without notches. */
export function readWheelNotch({ deltaMode, deltaY, wheelDeltaY, pageZoom, pixelRatio }: WheelReading): WheelNotch | null {
  if (deltaY === 0) return null
  if (deltaMode !== DELTA_PIXEL) {
    const notches = deltaMode === DELTA_LINE ? awayFromZero(deltaY / LINES_PER_NOTCH) : Math.sign(deltaY)
    return { notches, px: notches * NOTCH_PX }
  }
  if (isMacMouse(deltaY, pixelRatio)) return { notches: Math.sign(deltaY), px: deltaY }
  if (wheelDeltaY === null || wheelDeltaY === 0) return null
  const units = Math.abs(wheelDeltaY)
  // Checked before the notches: 40 px of a trackpad are 120 units too.
  if (Math.abs(units - Math.abs(deltaY) * TRACKPAD_UNITS_PER_PX) <= 1) return null
  const notches = Math.round((units * pageZoom) / NOTCH_UNITS)
  // The browser cuts the fraction off the divided units, which is worth up to one unit of the zoomed page.
  if (notches === 0 || Math.abs(units * pageZoom - notches * NOTCH_UNITS) > pageZoom + notches) return null
  return { notches: Math.sign(deltaY) * notches, px: deltaY }
}

/** Media time of what the browser would have scrolled. */
export const wheelTravelMs = (notch: WheelNotch, zoomIndex: number): number => Math.abs(notch.px) * msPerPixel(zoomIndex)

/** The fine step of a notch, negative for the past. Never more than the browser would have scrolled. */
export function wheelStepMs(notch: WheelNotch, zoomIndex: number): number {
  const travelMs = wheelTravelMs(notch, zoomIndex)
  const perNotch = NOTCH_MS[clampZoomIndex(zoomIndex)] ?? null
  const stepMs = perNotch === null ? travelMs : Math.min(travelMs, perNotch * Math.abs(notch.notches))
  return -Math.sign(notch.px) * stepMs
}

/** Not in the DOM types. */
function wheelDeltaY(event: WheelEvent): number | null {
  const value: unknown = Reflect.get(event, 'wheelDeltaY')
  return typeof value === 'number' ? value : null
}

/** The mode is read first: Firefox answers in pixels once the delta has been read without it. */
export function wheelNotchOf(event: WheelEvent): WheelNotch | null {
  const { deltaMode } = event
  return readWheelNotch({
    deltaMode,
    deltaY: event.deltaY,
    wheelDeltaY: wheelDeltaY(event),
    pageZoom: window.innerWidth > 0 && window.outerWidth > 0 ? window.outerWidth / window.innerWidth : 1,
    pixelRatio: window.devicePixelRatio,
  })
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
