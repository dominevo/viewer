/**
 * day-step — where the date pill's ‹ › arrows take the playhead.
 *
 * The same local wall-clock time on the previous / next calendar day (`shiftLocalDay`, never
 * ±24 h). Going forward is refused when that instant would lie in the future: the archive has
 * nothing there, so the arrow is disabled rather than clamped. Live (no playhead) steps from now.
 *
 * Pure — the timeline performs the seek through the same path as the date picker's commit.
 */
import { shiftLocalDay } from '../../../lib/local-day.js'

export interface DayStep {
  readonly targetMs: number
  /** The target is in the future; the arrow does nothing. */
  readonly disabled: boolean
}

export function dayStepTarget(playheadMs: number | null, deltaDays: -1 | 1, nowMs: number): DayStep {
  const targetMs = shiftLocalDay(playheadMs ?? nowMs, deltaDays)
  return { targetMs, disabled: deltaDays > 0 && targetMs > nowMs }
}
