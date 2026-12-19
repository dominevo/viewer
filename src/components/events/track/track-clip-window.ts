/**
 * track-clip-window — the recorded window a track's "Clip" tile plays, and the
 * rules that keep the player inside it (planning#1367).
 *
 * The operator's decision: the window is [track start − 5 s, track end + 5 s],
 * played in the track detail's media viewer, looping, with scrubbing and
 * seeking bounded to the window; the tile is HIDDEN when the camera's
 * recording does not cover it.
 *
 * Everything here is pure (no React, no network, no clock) so each rule is
 * asserted by value.
 *
 * ## What "covered" means
 *
 * The coverage the recording read returns is a merged set of recorded ranges.
 * The tile is offered when ANY footage overlaps the padded window (partial
 * coverage counts), and the window handed to the player is CLAMPED to the
 * footage: the hull of the overlapping parts. A window that starts before the
 * recording began plays from where the recording began, instead of dialling an
 * instant the hub has nothing for. Gaps strictly inside the hull are not cut
 * out — the recorded transport already crosses them.
 *
 * An unanswered read (`undefined`: still loading, failed, hub too old) is NOT
 * "not covered" in the data sense, but it is also not evidence of footage, so
 * the tile stays hidden until a read has actually answered with an overlap.
 */
import type { TimeRange } from '../../../timeline/coverage.js'

/** Lead-in before the track's first sighting, and tail after its last. */
export const TRACK_CLIP_PAD_MS = 5_000

/** Below this a clamped window is too short to be worth a player (a sliver of
 *  footage at the very edge of the recording). */
export const TRACK_CLIP_MIN_SPAN_MS = 1_000

/** How far past the end the playhead may report before the loop fires. The
 *  embed reports a send cursor that runs slightly ahead of the picture. */
export const TRACK_CLIP_END_TOLERANCE_MS = 250

export interface ClipWindow {
  readonly startMs: number
  readonly endMs: number
}

/** [firstSeen − pad, lastSeen + pad]. A track whose end precedes its start
 *  (an unfinished row) is treated as a single instant. */
export function trackClipWindow(firstSeenMs: number, lastSeenMs: number): ClipWindow {
  const end = Math.max(firstSeenMs, lastSeenMs)
  return { startMs: firstSeenMs - TRACK_CLIP_PAD_MS, endMs: end + TRACK_CLIP_PAD_MS }
}

/**
 * The window to play, or `null` when the tile must stay hidden.
 *
 * `coverage` is the merged, sorted recorded-range set (`ScopeCoverage.ranges`)
 * for a read that spans the requested window, or `undefined` while no read has
 * answered.
 */
export function resolveClipPlayback(
  requested: ClipWindow,
  coverage: readonly TimeRange[] | undefined,
): ClipWindow | null {
  if (coverage === undefined) return null
  let start = Infinity
  let end = -Infinity
  for (const range of coverage) {
    const from = Math.max(range.startMs, requested.startMs)
    const to = Math.min(range.endMs, requested.endMs)
    if (to <= from) continue
    start = Math.min(start, from)
    end = Math.max(end, to)
  }
  if (end - start < TRACK_CLIP_MIN_SPAN_MS) return null
  return { startMs: start, endMs: end }
}

/** Pins an instant to the window — the one clamp every seek, jog and scrub
 *  target goes through. */
export function clampToClipWindow(epochMs: number, window: ClipWindow): number {
  return Math.min(window.endMs, Math.max(window.startMs, epochMs))
}

/** The loop's memo: whether the end has already been answered. */
export type ClipLoopArm = 'armed' | 'fired'

export interface ClipLoopStep {
  /** Where to seek, or `null` when nothing has to move. */
  readonly seekTo: number | null
  readonly arm: ClipLoopArm
}

/**
 * Decide, off a reported playhead, whether the clip has to go back to its
 * start.
 *
 * The playhead keeps reporting past the end until the seek lands, so firing on
 * every report would dial the camera repeatedly. `arm` is that memo: one seek
 * per crossing, re-armed as soon as a report is back inside the window. A
 * playhead BEFORE the window (a seek that landed on the pre-roll) is pulled
 * forward the same way.
 */
export function stepClipLoop(
  arm: ClipLoopArm,
  playheadMs: number | null,
  window: ClipWindow,
): ClipLoopStep {
  if (playheadMs === null) return { seekTo: null, arm }
  const outside =
    playheadMs >= window.endMs + TRACK_CLIP_END_TOLERANCE_MS ||
    playheadMs < window.startMs - TRACK_CLIP_END_TOLERANCE_MS
  if (!outside) return { seekTo: null, arm: 'armed' }
  if (arm === 'fired') return { seekTo: null, arm: 'fired' }
  return { seekTo: window.startMs, arm: 'fired' }
}

/** What the detail's top block shows. */
export type HeroMode = 'shot' | 'clip'

/**
 * The top block's mode. The Clip was opened FOR a track (`clipOpenFor` is that
 * track's key, not a flag): prev/next swaps the track in place, so a different
 * key reads as the still on the same render and the player unmounts. And the
 * Clip is shown only while a recording covers the window (`window` non-null) —
 * the same answer that decides whether the switch exists at all.
 */
export function resolveHeroMode(
  clipOpenFor: string | null,
  trackKey: string,
  window: ClipWindow | null,
): HeroMode {
  return clipOpenFor === trackKey && window !== null ? 'clip' : 'shot'
}
