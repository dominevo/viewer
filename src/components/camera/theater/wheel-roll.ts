/**
 * wheel-roll — a mouse wheel turned slowly picks a second, rolled quickly it crosses the day (planning#1722).
 *
 * A notch on its own takes the fine step of its zoom. Notches that follow each other quickly grow by equal factors to
 * the full step, which is what the browser would have scrolled. A pause or a change of direction starts fine again.
 * Pure: the caller keeps the state between two turns.
 */
import { wheelNotchOf, wheelStepMs, wheelTravelMs, type WheelNotch } from './timeline-steps.js'

/** Notches closer than this are one quick roll. */
export const QUICK_GAP_MS = 120
/** Longer than this and the roll is over. Between the two the finger was lifted, or the hand is slowing down. */
export const PAUSE_MS = 400
/** Quick notches after the first until the step is full: the fifth notch goes as far as the browser would. */
export const NOTCHES_TO_FULL = 4
/** What a notch that is not quick takes back, so that slowing down ends fine and lifting a finger costs little. */
const SLOW_LOSS = 2
/** Within this of a trackpad's move everything is the trackpad: one of its deltas can look like a notch. */
export const TRACKPAD_HOLD_MS = 200

export interface WheelRoll {
  readonly lastNotchMs: number
  readonly direction: number
  /** 0 is the fine step, {@link NOTCHES_TO_FULL} the full one. */
  readonly growth: number
  readonly lastTrackpadMs: number
}

export const STILL_WHEEL: WheelRoll = {
  lastNotchMs: Number.NEGATIVE_INFINITY,
  direction: 0,
  growth: 0,
  lastTrackpadMs: Number.NEGATIVE_INFINITY,
}

export interface WheelTurn {
  readonly atMs: number
  /** `null`: not a mouse wheel. */
  readonly notch: WheelNotch | null
  readonly zoomIndex: number
}

export interface WheelRollStep {
  readonly roll: WheelRoll
  /** Negative is back in time; `null` leaves the turn to the browser. */
  readonly deltaMs: number | null
}

function growthAt(roll: WheelRoll, atMs: number, direction: number): number {
  const gapMs = atMs - roll.lastNotchMs
  if (direction !== roll.direction || gapMs > PAUSE_MS) return 0
  return gapMs <= QUICK_GAP_MS ? Math.min(NOTCHES_TO_FULL, roll.growth + 1) : Math.max(0, roll.growth - SLOW_LOSS)
}

export function turnWheel(roll: WheelRoll, { atMs, notch, zoomIndex }: WheelTurn): WheelRollStep {
  if (notch === null || atMs - roll.lastTrackpadMs <= TRACKPAD_HOLD_MS) {
    return { roll: { ...STILL_WHEEL, lastTrackpadMs: atMs }, deltaMs: null }
  }
  // The browser may put several notches in one event: they are the quickest of all.
  const count = Math.abs(notch.notches)
  const one: WheelNotch = { notches: notch.notches / count, px: notch.px / count }
  const direction = Math.sign(one.px)
  const fineMs = Math.abs(wheelStepMs(one, zoomIndex))
  const fullMs = wheelTravelMs(one, zoomIndex)
  const first = growthAt(roll, atMs, direction)
  const growths = Array.from({ length: count }, (_, index) => Math.min(NOTCHES_TO_FULL, first + index))
  const stepMs = growths.reduce((sum, growth) => sum + fineMs * (fullMs / fineMs) ** (growth / NOTCHES_TO_FULL), 0)
  return {
    roll: { ...roll, lastNotchMs: atMs, direction, growth: growths[growths.length - 1] ?? first },
    deltaMs: -direction * stepMs,
  }
}

/** {@link turnWheel} for a browser's event. */
export function turnWheelEvent(roll: WheelRoll, event: WheelEvent, zoomIndex: number): WheelRollStep {
  // Control and the wheel is the browser's zoom, and a pinch on a trackpad arrives the same way.
  if (event.ctrlKey || event.metaKey) return { roll, deltaMs: null }
  return turnWheel(roll, { atMs: event.timeStamp, notch: wheelNotchOf(event), zoomIndex })
}
