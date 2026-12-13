/**
 * use-timeline-day-window — which calendar day the timeline shows, and how far
 * back its scroller reaches.
 *
 * Owned by the timeline core: the day is derived from the playback machine's
 * active epoch, and the vertical list extends one day into the past per
 * near-bottom hit. The host says whether it wants a forward move to keep the
 * days already loaded (the camera's clips mode does).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { PlaybackMachineMode } from '@dominevo/ui-library/playback'
import { shiftLocalDay } from '../../../../lib/local-day.js'
import { localDayWindow } from '../heatmap-scrub.js'
import { isSettledDayChange, nextLookbackDaysAfterDayChange } from '../lookback-walk.js'

/**
 * Progressive infinite back-scroll: the VERTICAL timeline (cluster cards +
 * activity bars + scroll content height) extends one extra day into the past
 * each time the user scrolls within ~one screen of the oldest end, up to
 * MAX_LOOKBACK_DAYS. The HEATMAP stays single-day (see dayWindow).
 */
export const MAX_LOOKBACK_DAYS = 30

export interface TimelineDayWindowInput {
  readonly mode: PlaybackMachineMode
  readonly activeEpoch: number | null
  readonly nowMs: number
  /** A forward day change keeps the days already loaded instead of trimming them. */
  readonly keepOnForward: boolean
}

export interface TimelineDayWindow {
  readonly viewedEpoch: number
  readonly dayWindow: { readonly from: number; readonly to: number }
  readonly dayFrom: number
  readonly lookbackDays: number
  readonly setLookbackDays: (update: (days: number) => number) => void
  readonly timelineFromMs: number
  readonly extendLookback: () => void
}

export function useTimelineDayWindow({
  mode,
  activeEpoch,
  nowMs,
  keepOnForward,
}: TimelineDayWindowInput): TimelineDayWindow {
  const viewedEpoch = activeEpoch ?? nowMs
  // `localDayWindow` (heatmap-scrub.ts) rather than a local `setHours`: the
  // compact on-demand timeline spans the same domain, and a second derivation
  // is how the cursor and the tape would end up on two different days.
  // ALWAYS the full calendar day (local midnight → next midnight, 23/24/25 h),
  // for every day — including TODAY. The heatmap strip, coverage bands, cursor
  // and scrub fraction share that domain so today reads identically to past days.
  const dayWindow = useMemo(() => {
    const w = localDayWindow(viewedEpoch)
    return { from: w.fromMs, to: w.toMs }
  }, [viewedEpoch])
  const dayFrom = dayWindow.from

  // ─── Progressive back-scroll (VERTICAL timeline only) ────────────────
  // Only the vertical timeline's data window + content height extend backwards:
  // one extra day per near-bottom hit, capped at MAX_LOOKBACK_DAYS.
  const [lookbackDays, setLookbackDays] = useState(1)
  const timelineFromMs = shiftLocalDay(dayFrom, 1 - lookbackDays)
  const extendLookback = useCallback(
    () => setLookbackDays((d) => Math.min(MAX_LOOKBACK_DAYS, d + 1)),
    [],
  )
  // Adjust `lookbackDays` whenever the viewed day SETTLES on a different one
  // (‹/› nav, date panel, a tap/seek that lands on another day, or go-live
  // returning to today) — never mid-drag, and never by simply collapsing to
  // 1. `dayFrom` is derived from `selectActiveEpoch`, which is the drag's
  // per-frame `seekTarget` while `mode === 'seeking'`, so dragging the
  // list backward across a midnight boundary flips `dayFrom` for every
  // straddling frame — resetting on each of those flips collapsed the
  // scrollable content out from under the finger and false-triggered
  // GO_LIVE (`atLiveEdge` read the resulting clamped-near-zero offset as
  // "scrolled home"): the cursor visibly "returned to live" for an instant
  // mid-drag (3.4c, `isSettledDayChange`). And a blanket reset-to-1 on every
  // SETTLED change was its own bug (3.4b, `nextLookbackDaysAfterDayChange`):
  // tapping any card from a day already inside the loaded lookback window —
  // ordinary "watch a video from the history I scrolled into" — discarded
  // that window and snapped the scroll position back toward the top. This
  // ref tracks the last SETTLED day so a run of seeking-mode flicker is
  // compared against, and collapsed into, exactly one adjustment once the
  // gesture actually lands.
  const settledDayFromRef = useRef(dayFrom)
  useEffect(() => {
    if (isSettledDayChange({
      mode: mode,
      previousSettledDayFrom: settledDayFromRef.current,
      nextDayFrom: dayFrom,
    })) {
      setLookbackDays((prevLookbackDays) =>
        nextLookbackDaysAfterDayChange({
          previousDayFrom: settledDayFromRef.current,
          previousLookbackDays: prevLookbackDays,
          nextDayFrom: dayFrom,
          maxLookbackDays: MAX_LOOKBACK_DAYS,
          // Clips mode: scrolling back up (or go-live) keeps the clips already
          // loaded and only adds the newer ones — never empties the list.
          keepOnForward,
        }),
      )
    }
    if (mode !== 'seeking') settledDayFromRef.current = dayFrom
  }, [dayFrom, mode, keepOnForward])

  return { viewedEpoch, dayWindow, dayFrom, lookbackDays, setLookbackDays, timelineFromMs, extendLookback }
}
