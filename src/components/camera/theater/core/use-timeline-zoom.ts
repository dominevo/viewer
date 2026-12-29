/**
 * use-timeline-zoom — the timeline's visible RANGE and the motion between ranges.
 *
 * Owned by the timeline core, not by any camera: the index, the Auto mode that
 * drives it from scrub velocity, and the scaleY ease that carries the eye from
 * one range to the next. A host that locks the range (the camera's clips mode)
 * writes `setZoomMode('fixed')` itself.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { cancelAnimation, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'

import { beginAutoZoom, type AutoZoomState } from '../../../../utils/auto-zoom-map.js'
import { useReducedMotion } from '../../../../theme/motion.js'
import { clampZoomIndex, DEFAULT_ZOOM_INDEX } from '../../../../timeline/zoom-levels.js'
import { pxPerHour } from '../../../../timeline/timeline-geometry.js'
import {
  ZOOM_SHIFT_MS,
  zoomShiftEase,
  zoomShiftScaleStart,
  shouldAnimateZoomShift,
} from '../timeline-zoom-shift.js'
import type { TimelineZoomMode } from '../timeline-zoom-mode.js'

export interface TimelineZoom {
  readonly zoomIndex: number
  readonly setZoomIndex: (index: number) => void
  readonly zoomMode: TimelineZoomMode
  readonly setZoomMode: (mode: TimelineZoomMode) => void
  /** Auto-zoom's running state; the scrub verbs advance it per velocity sample. */
  readonly autoZoomRef: RefObject<AutoZoomState>
  /** The last epoch a scrub reported; the zoom-driven re-centre reads it. */
  readonly lastScrubEpochRef: RefObject<number | null>
  readonly handleZoomIndexChange: (index: number) => void
  readonly handleZoomModeChange: (mode: TimelineZoomMode) => void
  /** Animated scaleY of the list while the range grows or shrinks. */
  readonly zoomScaleY: SharedValue<number>
}

export function useTimelineZoom(): TimelineZoom {
  const reducedMotion = useReducedMotion()
  // ─── Zoom (the timeline's visible RANGE) ──────────────────────────
  //
  // One setting, one control: the footer's range button owns it outright. It
  // used to be a (−)/(+) pair stepping this index with the value shown nowhere.
  // Auto mode drives the same index from scrub velocity (`auto-zoom-map.ts`);
  // the chip then reads "Auto" until the operator picks a fixed span.
  const [zoomIndex, setZoomIndex] = useState(DEFAULT_ZOOM_INDEX)
  const [zoomMode, setZoomMode] = useState<TimelineZoomMode>('fixed')
  const autoZoomRef = useRef<AutoZoomState>(beginAutoZoom(DEFAULT_ZOOM_INDEX, 0))
  const lastScrubEpochRef = useRef<number | null>(null)
  const handleZoomIndexChange = useCallback((index: number) => {
    setZoomIndex(clampZoomIndex(index))
  }, [])
  const handleZoomModeChange = useCallback((mode: TimelineZoomMode) => {
    setZoomMode(mode)
    if (mode === 'auto') {
      // Seed Auto from the span currently on screen — functional update so we
      // do not close over a stale index and do not need the later zoomIndexRef.
      setZoomIndex((current) => {
        autoZoomRef.current = beginAutoZoom(current, Date.now())
        return current
      })
    }
  }, [])

  // ─── Zoom RANGE transition (grow / shrink) ──────────────────────────
  // Layout jumps to the new zoomIndex geometry; a scaleY transform eases from
  // oldPxPerHour/newPxPerHour → 1 so the column visibly extends or contracts.
  // Origin is the playhead (`indicatorPx`). Same transform-not-layout rule as
  // the cursor shift — see `timeline-zoom-shift.ts`.
  const zoomScaleY = useSharedValue<number>(1)
  const prevZoomForScaleRef = useRef(zoomIndex)
  useEffect(() => {
    const previous = prevZoomForScaleRef.current
    if (previous === zoomIndex) return
    prevZoomForScaleRef.current = zoomIndex
    const fromPph = pxPerHour(previous)
    const toPph = pxPerHour(zoomIndex)
    if (reducedMotion || !shouldAnimateZoomShift(fromPph, toPph)) {
      cancelAnimation(zoomScaleY)
      zoomScaleY.set(1)
      return
    }
    // Writing the start value cancels a transition still in flight.
    zoomScaleY.set(zoomShiftScaleStart(fromPph, toPph))
    zoomScaleY.set(withTiming(1, { duration: ZOOM_SHIFT_MS, easing: zoomShiftEase }))
  }, [zoomIndex, zoomScaleY, reducedMotion])
  // Unmount only: the transition above re-runs on every range change, and
  // stopping one there would freeze the scale at a non-zero value with no run
  // left to carry it home.
  useEffect(
    () => () => {
      cancelAnimation(zoomScaleY)
    },
    [zoomScaleY],
  )

  return {
    zoomIndex,
    setZoomIndex,
    zoomMode,
    setZoomMode,
    autoZoomRef,
    lastScrubEpochRef,
    handleZoomIndexChange,
    handleZoomModeChange,
    zoomScaleY,
  }
}
