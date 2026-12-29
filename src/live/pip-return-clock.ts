/**
 * Process-wide clock for the #1214 probes: when the app last became `active`,
 * what the root touch probe last logged, and when the last PiP return happened.
 * Pure state plus the pure decisions in `pip-foreground.ts`; no logging here.
 */
import { shouldLogRootTouch, withinPipReturnWindow } from '../lib/pip-foreground.js'

let lastActiveAt: number | null = null
let firstTouchPending = true
let lastTouchLoggedAt: number | null = null
let pipReturnAt: number | null = null

export function noteActive(nowMs: number): void {
  lastActiveAt = nowMs
  firstTouchPending = true
}

export function notePipReturn(nowMs: number): void {
  pipReturnAt = nowMs
}

/** True while the gesture probes should log (30 s after a PiP return). */
export function inPipReturnWindow(nowMs: number): boolean {
  return withinPipReturnWindow(nowMs, pipReturnAt)
}

export interface RootTouchSample {
  /** Milliseconds since the last `active`, null before the first one. */
  readonly sinceActiveMs: number | null
}

/** Records a root touch; returns the sample to log, or null when throttled. */
export function sampleRootTouch(nowMs: number): RootTouchSample | null {
  const log = shouldLogRootTouch({ firstSinceActive: firstTouchPending, nowMs, lastLoggedMs: lastTouchLoggedAt })
  if (!log) return null
  firstTouchPending = false
  lastTouchLoggedAt = nowMs
  return { sinceActiveMs: lastActiveAt === null ? null : nowMs - lastActiveAt }
}

export function resetPipReturnClock(): void {
  lastActiveAt = null
  firstTouchPending = true
  lastTouchLoggedAt = null
  pipReturnAt = null
}
