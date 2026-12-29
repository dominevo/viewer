/**
 * use-timeline-drag-clock — when the clock on the playhead shows, and which time (planning#1722). The scrub says when a
 * hand takes and leaves the list and where a release would land; `timeline-drag-clock.ts` hands it to what draws it.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { createDragClock, type DragClock } from '../../../timeline/timeline-drag-clock.js'

export interface TimelineDragClockInput {
  readonly topMs: number
  readonly zoomIndex: number
  /** The time a release at this scroll offset would land on. */
  readonly landingEpoch: (offsetY: number) => number
}

export interface TimelineDragClockControl {
  readonly dragClock: DragClock
  readonly begin: (offsetY: number) => void
  /** The list moved. Nothing outside a drag: a wheel, a glide and our own scrolls show no clock. */
  readonly moved: (offsetY: number) => void
  readonly end: () => void
}

export function useTimelineDragClock({ topMs, zoomIndex, landingEpoch }: TimelineDragClockInput): TimelineDragClockControl {
  const [dragClock] = useState(createDragClock)
  /** `null`: no hand on the list. */
  const offsetRef = useRef<number | null>(null)

  const begin = useCallback((offsetY: number): void => {
    offsetRef.current = offsetY
    dragClock.show(landingEpoch(offsetY), offsetY)
  }, [dragClock, landingEpoch])
  const moved = useCallback((offsetY: number): void => {
    if (offsetRef.current !== null) begin(offsetY)
  }, [begin])
  const end = useCallback((): void => {
    offsetRef.current = null
    dragClock.hide()
  }, [dragClock])

  // The live edge moves on every second under a hand that holds still, and where a release lands moves with it. Not on
  // a change of zoom: the old offset means another time there, and the list is about to be put at the new one.
  const axisRef = useRef({ topMs, zoomIndex })
  useEffect(() => {
    const before = axisRef.current
    axisRef.current = { topMs, zoomIndex }
    if (before.topMs !== topMs && before.zoomIndex === zoomIndex && offsetRef.current !== null) moved(offsetRef.current)
  }, [topMs, zoomIndex, moved])
  useEffect(() => end, [end])

  return { dragClock, begin, moved, end }
}
