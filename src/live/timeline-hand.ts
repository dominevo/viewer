/**
 * timeline-hand — whose hand is behind the timeline call that is running right now (planning#1368).
 *
 * The scrub hook decides that a gesture is over later than it is: 80 ms after the finger left, when the list stops
 * gliding, 300 ms after the last turn of a wheel. The machine and the player are then called synchronously, so what
 * the hook knows is held here around that one call and read by `timeline-recorder.ts`, without a new argument through
 * every callback in between. The app's own seeks (the next clip, leaving the clips) say so the same way.
 */
import type { ReleasedBy } from './timeline-gesture.js'

export interface TimelineHand {
  /** `edge`: the scroll reached the live end. `app`: nobody's hand. */
  readonly by: ReleasedBy | 'edge' | 'app'
  /** When that hand did it, which is before the call. */
  readonly atMs: number
}

let current: TimelineHand | null = null

export function withTimelineHand(hand: TimelineHand, run: () => void): void {
  const before = current
  current = hand
  try {
    run()
  } finally {
    current = before
  }
}

/** `null`: the call comes straight from a press or a release, and it is happening now. */
export function timelineHand(): TimelineHand | null {
  return current
}
