/**
 * use-timeline-drag-clock — when the clock on the playhead shows, and which time (planning#1722). The scrub says when a
 * hand takes and leaves the list and where a release would land; `timeline-drag-clock.ts` hands it to what draws it.
 *
 * A phone can owe the end of a drag: a touch the system cancels reports none, nor does a list that is mounted anew
 * under the finger. So the clock also goes with everything that takes the list or the screen from the hand, and after
 * a while without a move.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Platform } from 'react-native'

import { createDragClock, type DragClock } from '../../../timeline/timeline-drag-clock.js'

/** The list has not moved for this long: the hand is taken for gone, until it moves again. */
const STILL_HAND_MS = 10_000

export interface TimelineDragClockInput {
  readonly topMs: number
  readonly zoomIndex: number
  readonly hidden: boolean
  /** The time a release at this scroll offset would land on. */
  readonly landingEpoch: (offsetY: number) => number
  /** The app went to the background, which takes the touch from a phone's screen. Must be stable. */
  readonly onTouchLost: () => void
}

export interface TimelineDragClockControl {
  readonly dragClock: DragClock
  readonly begin: (offsetY: number) => void
  /** The list moved. Nothing outside a drag: a wheel, a glide and our own scrolls show no clock. */
  readonly moved: (offsetY: number, byHand: boolean) => void
  /** Away until the hand moves the list again: a drag that is still on is not cut short. */
  readonly pause: () => void
  readonly end: () => void
}

export function useTimelineDragClock({ topMs, zoomIndex, hidden, landingEpoch, onTouchLost }: TimelineDragClockInput): TimelineDragClockControl {
  const [dragClock] = useState(createDragClock)
  /** `null`: no hand on the list. */
  const offsetRef = useRef<number | null>(null)
  const pausedRef = useRef(false)
  const stillTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const pause = useCallback((): void => {
    if (stillTimerRef.current !== null) clearTimeout(stillTimerRef.current)
    stillTimerRef.current = null
    pausedRef.current = true
    dragClock.hide()
  }, [dragClock])
  const end = useCallback((): void => {
    offsetRef.current = null
    pause()
  }, [pause])
  /** Where the list is means another time by now: say it, unless the clock is away. No sign of a hand. */
  const refresh = useCallback((): void => {
    if (offsetRef.current !== null && !pausedRef.current) dragClock.show(landingEpoch(offsetRef.current), offsetRef.current)
  }, [dragClock, landingEpoch])
  const begin = useCallback((offsetY: number): void => {
    offsetRef.current = offsetY
    pausedRef.current = false
    if (stillTimerRef.current !== null) clearTimeout(stillTimerRef.current)
    stillTimerRef.current = setTimeout(pause, STILL_HAND_MS)
    refresh()
  }, [refresh, pause])
  const moved = useCallback((offsetY: number, byHand: boolean): void => {
    if (offsetRef.current === null) return
    if (offsetRef.current === offsetY) refresh()
    else if (byHand || !pausedRef.current) begin(offsetY)
    else offsetRef.current = offsetY
  }, [begin, refresh])

  // The live edge moves on every second under a hand that holds still, and where a release lands moves with it. Not on
  // a change of zoom: the old offset means another time there, and the list is about to be put at the new one.
  const axisRef = useRef({ topMs, zoomIndex })
  useEffect(() => {
    const before = axisRef.current
    axisRef.current = { topMs, zoomIndex }
    if (before.topMs !== topMs && before.zoomIndex === zoomIndex) refresh()
  }, [topMs, zoomIndex, refresh])

  useEffect(() => {
    if (hidden) end()
  }, [hidden, end])
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') return
      end()
      // Not at `inactive`, which a system sheet over the app is too, nor in a browser, where a button can stay down.
      if (state === 'background' && Platform.OS !== 'web') onTouchLost()
    })
    return () => subscription.remove()
  }, [end, onTouchLost])
  useEffect(() => end, [end])

  return { dragClock, begin, moved, pause, end }
}
