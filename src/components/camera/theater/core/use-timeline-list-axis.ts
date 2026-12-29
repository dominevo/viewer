/**
 * use-timeline-list-axis — the compressed "list" axis and what it draws.
 *
 * Owned by the timeline core: given an axis that packs entries one after the
 * other (visits, clips, notification entries) with the dead time between them
 * collapsed, this derives the epoch <-> offset map the scroll gestures use,
 * the markers for the collapsed gaps, and the ruler ticks. With no axis the
 * list is the ordinary linear time axis and all three are absent.
 */
import { useMemo } from 'react'

import {
  clipAxisEpochToOffset,
  clipAxisOffsetToEpoch,
  clipAxisTicks,
  type ClipAxis,
} from '../../../../clips/clip-axis.js'
import { TIMELINE_ROW_HEIGHT } from '../../../../timeline/zoom-levels.js'
import type { TimelineEpochMap } from '../../../../timeline/timeline-geometry.js'

/**
 * Shortest hole clips mode LABELS on its compressed axis.
 *
 * One constant for both readers: the axis decides which gaps are collapsed
 * time (and counts them into `collapsedMs`), and the scroller draws an
 * "⋯ 2h 14m" marker for exactly those. Two literals would eventually disagree,
 * and the visible result — a labelled gap the axis never collapsed, or a
 * collapsed one with no marker — reads as a rendering bug rather than a
 * mismatch of two numbers.
 */
export const CLIP_AXIS_MIN_GAP_MS = 2_000

/** A collapsed stretch of dead time the scroller labels ("⋯ 2h 14m"). */
export interface TimelineGapMarker {
  readonly topPx: number
  readonly heightPx: number
  readonly durationMs: number
}

export interface TimelineListAxis {
  readonly epochMap: TimelineEpochMap | null
  readonly gapMarkers: readonly TimelineGapMarker[] | undefined
  /** Ruler tick offsets for the compressed axis; the linear axis draws its own grid. */
  readonly axisTicks: readonly number[] | undefined
}

export function useTimelineListAxis(axis: ClipAxis | null, topMs: number): TimelineListAxis {
  const epochMap = useMemo((): TimelineEpochMap | null => {
    if (axis === null) return null
    return {
      epochToOffset: (epochMs) => clipAxisEpochToOffset(axis, epochMs),
      offsetToEpoch: (offsetY) => clipAxisOffsetToEpoch(axis, topMs, offsetY),
      contentSpanPx: axis.contentSpanPx,
    }
  }, [axis, topMs])

  const gapMarkers = useMemo(() => {
    if (axis === null) return undefined
    return axis.slots
      .filter(
        (s): s is Extract<typeof s, { kind: 'gap' }> =>
          s.kind === 'gap' && s.durationMs >= CLIP_AXIS_MIN_GAP_MS,
      )
      .map((s) => ({ topPx: s.topPx, heightPx: s.heightPx, durationMs: s.durationMs }))
  }, [axis])

  // Clips-mode ruler: "discontinuous is fine as long as it is continuous
  // within one clip's interval" (operator). Regular hour ticks would lie on
  // this compressed axis — `axisTicks` derives ticks PER CLIP from that
  // clip's own linear scale instead, and never inside a gap. Same target
  // spacing as the linear axis's own row grid, for a comparable ruler density.
  const axisTicks = useMemo(() => {
    if (axis === null) return undefined
    return clipAxisTicks(axis, { targetSpacingPx: TIMELINE_ROW_HEIGHT })
  }, [axis])

  return { epochMap, gapMarkers, axisTicks }
}
