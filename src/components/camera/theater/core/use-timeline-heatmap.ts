/**
 * use-timeline-heatmap — the day strip's cursor, its tap and scrub verbs, and
 * its density bins.
 *
 * Owned by the timeline core: the strip spans the viewed day's full window, and
 * a press on it names an instant the same way the cursor inverts it. What the
 * press does with the instant (seek, pick a file) stays the host's choice; this
 * hook offers the seek and scrub verbs and the mapping both are built on.
 */
import { useCallback, useMemo } from 'react'

import type { ScrubSource } from '@dominevo/ui-library/playback'
import { usePaletteView } from '../../../../../shared/palette.js'
import { heatmapCursorFraction } from '../mock-data.js'
import { dayFractionToEpoch, epochToDayFraction } from '../heatmap-scrub.js'
import { composeHeatmapBins, type HeatmapBinSources } from '../event-highlights.js'

export interface TimelineHeatmapInput {
  readonly activeEpoch: number | null
  readonly nowMs: number
  readonly dayWindow: { readonly from: number; readonly to: number }
  readonly onSeek: (epochMs: number, source: ScrubSource) => void
  readonly onScrubBegin: (source: ScrubSource) => void
  readonly onScrubMove: (epochMs: number, source: ScrubSource) => void
  readonly onScrubCommit: (epochMs: number, source: ScrubSource) => void
  /** The detections the strip counts, already filtered to what the operator asked for. */
  readonly detections: NonNullable<HeatmapBinSources['detections']>
  readonly motion: NonNullable<HeatmapBinSources['motion']>
  readonly audio: NonNullable<HeatmapBinSources['audio']>
  /** A lane that is switched off supplies no buckets. */
  readonly showMotion: boolean
  readonly showAudio: boolean
  readonly classToMacro: HeatmapBinSources['classToMacro']
}

export interface TimelineHeatmap {
  readonly cursorFraction: number
  readonly fractionToEpoch: (fraction: number) => number
  readonly handleSeekFraction: (fraction: number) => void
  readonly handleScrubStart: () => void
  readonly handleScrubFraction: (fraction: number) => void
  readonly handleScrubEndFraction: (fraction: number) => void
  readonly bins: ReturnType<typeof composeHeatmapBins>
}

export function useTimelineHeatmap({
  activeEpoch,
  nowMs,
  dayWindow,
  onSeek,
  onScrubBegin,
  onScrubMove,
  onScrubCommit,
  detections,
  motion,
  audio,
  showMotion,
  showAudio,
  classToMacro,
}: TimelineHeatmapInput): TimelineHeatmap {
  const palette = usePaletteView()
  // The heatmap + scrub geometry span the FULL day window, NOT the recorded
  // span — so midnight is always the left edge. Coverage draws as bands within.
  const cursorFraction = useMemo(() => {
    const epoch = activeEpoch
    if (epoch === null) return heatmapCursorFraction(nowMs)
    // SAME mapping the tap-seek inverts (see `fractionToEpoch`) so a tap at f and
    // the cursor for the resulting epoch land on the exact same pixel.
    return epochToDayFraction(epoch, dayWindow.from, dayWindow.to)
  }, [activeEpoch, dayWindow, nowMs])

  // Tap/scrub the heatmap → the EXACT pointed time over the day window. Natural
  // navigation: never snapped to the nearest recorded segment.
  const fractionToEpoch = useCallback(
    (fraction: number): number => dayFractionToEpoch(fraction, dayWindow.from, dayWindow.to),
    [dayWindow.from, dayWindow.to],
  )
  const handleSeekFraction = useCallback(
    (fraction: number): void => onSeek(fractionToEpoch(fraction), 'heatmap'),
    [fractionToEpoch, onSeek],
  )
  const handleScrubStart = useCallback((): void => onScrubBegin('heatmap'), [onScrubBegin])
  const handleScrubFraction = useCallback(
    (fraction: number): void => onScrubMove(fractionToEpoch(fraction), 'heatmap'),
    [fractionToEpoch, onScrubMove],
  )
  const handleScrubEndFraction = useCallback(
    (fraction: number): void => onScrubCommit(fractionToEpoch(fraction), 'heatmap'),
    [fractionToEpoch, onScrubCommit],
  )

  // The SAME composition the on-demand overlay's tape uses: a chip that is off
  // supplies no buckets, which `composeHeatmapBins` treats exactly as an empty
  // lane. The three lanes are not assembled twice in this app.
  const bins = useMemo(
    () =>
      composeHeatmapBins({
        dayStartMs: dayWindow.from,
        detections,
        motion: showMotion ? motion : [],
        audio: showAudio ? audio : [],
        classToMacro,
      }),
    [detections, dayWindow.from, showMotion, showAudio, audio, motion, classToMacro, palette],
  )

  return {
    cursorFraction,
    fractionToEpoch,
    handleSeekFraction,
    handleScrubStart,
    handleScrubFraction,
    handleScrubEndFraction,
    bins,
  }
}
