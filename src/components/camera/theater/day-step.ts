/**
 * day-step — where the date pill's ‹ › arrows take the playhead.
 *
 * The same local wall-clock time on the previous / next calendar day (`shiftLocalDay`, never
 * ±24 h). Going forward from a day before today lands on that time tomorrow, or on `now` — the
 * latest instant the archive has — when that time of day has not come yet. It is refused only
 * when the playhead is already on today (live included): there is no later day to step to.
 *
 * Pure — the timeline performs the seek through the same path as the date picker's commit.
 */
import { shiftLocalDay, startOfLocalDay } from '../../../lib/local-day.js'

export interface DayStep {
  readonly targetMs: number
  /** The playhead is already on today: › does nothing. */
  readonly disabled: boolean
}

export function dayStepTarget(playheadMs: number | null, deltaDays: -1 | 1, nowMs: number): DayStep {
  const fromMs = playheadMs ?? nowMs
  const shifted = shiftLocalDay(fromMs, deltaDays)
  if (deltaDays < 0) return { targetMs: shifted, disabled: false }
  if (startOfLocalDay(fromMs) >= startOfLocalDay(nowMs)) return { targetMs: nowMs, disabled: true }
  return { targetMs: Math.min(shifted, nowMs), disabled: false }
}
