/**
 * use-held-clip-window — the Clip tile's gate, held across re-reads.
 *
 * The availability read is keyed by the track's padded window, so a live track
 * whose `lastSeen` keeps moving re-keys it, and `data` is `undefined` while the
 * new read is in flight. Resolving the gate straight off `data` therefore
 * flipped the tile to hidden — and, with the clip selected, unmounted the
 * player — on every tick.
 *
 *  - unselected: the gate keeps its LAST ANSWERED value while a read is in
 *    flight, and follows each new answer;
 *  - selected: the window is FROZEN, so neither a moving `lastSeen` nor a new
 *    answer re-dials or drops the playing clip.
 *
 * `key` identifies the subject (camera + track): a different one starts empty.
 */
import { useState } from 'react'
import type { TimeRange } from '../../../timeline/coverage.js'
import { resolveClipPlayback, type ClipWindow } from './track-clip-window.js'

interface Held {
  readonly key: string
  readonly window: ClipWindow | null
}

function sameWindow(a: ClipWindow | null, b: ClipWindow | null): boolean {
  if (a === null || b === null) return a === b
  return a.startMs === b.startMs && a.endMs === b.endMs
}

export function useHeldClipWindow(
  key: string,
  requested: ClipWindow,
  ranges: readonly TimeRange[] | undefined,
  selected: boolean,
): ClipWindow | null {
  const [held, setHeld] = useState<Held | null>(null)
  const current = held !== null && held.key === key ? held : null
  if (ranges !== undefined && !selected) {
    const next = resolveClipPlayback(requested, ranges)
    if (current === null || !sameWindow(current.window, next)) setHeld({ key, window: next })
  }
  return current?.window ?? null
}
