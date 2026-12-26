/**
 * use-timeline-measure — the camera screen's half of the `live:timeline` line (planning#1368).
 *
 * Holds the screen's `TimelineRecorder` and ends its open gesture when the viewer takes another camera, leaves, or puts
 * the app in the background. What the line means is in `timeline-gesture.ts`. It renders nothing, keeps no timer and
 * asks the network nothing.
 */
import { useEffect, useState, type RefObject } from 'react'
import { AppState } from 'react-native'

import { isLogVerbose, log, shouldShip } from '../lib/logger.js'
import type { LiveOpenReport } from './live-open-report.js'
import type { LiveViewHandle } from './live-view-types.js'
import type { TimelineGestureReport } from './timeline-gesture-report.js'
import { TimelineRecorder } from './timeline-recorder.js'
import { liveOpenContextOf, type LiveOpenInput } from './use-live-open.js'

/** Shipped to the hub at `info` (`ALWAYS_SHIP_SCOPES`): one line per gesture. */
export const TIMELINE_SCOPE = 'live:timeline'

/** What a player host passes on from its page for this line (`LiveViewProps.timelineMeasure`). */
export interface TimelineMeasurePort {
  readonly pageReported: (report: TimelineGestureReport) => void
  readonly openReported: (report: LiveOpenReport) => void
  /** Which page the player is in now (`live-open.ts`, `warmPage`). */
  readonly pageIs: (page: 'own' | 'ready') => void
}

export type TimelineMeasureInput = Pick<LiveOpenInput, 'deviceId' | 'target' | 'power' | 'getRoute'>

export function useTimelineMeasure(
  input: TimelineMeasureInput,
  player: RefObject<Pick<LiveViewHandle, 'measureGesture'> | null>,
): TimelineRecorder {
  const { deviceId } = input
  const [recorder] = useState(
    () =>
      new TimelineRecorder({
        now: () => Date.now(),
        // Always true while the scope is in `ALWAYS_SHIP_SCOPES`; taken out of it, only debug mode measures.
        enabled: () => shouldShip('info', TIMELINE_SCOPE, isLogVerbose()),
        write: (line) => log.info(TIMELINE_SCOPE, 'timeline gesture', line),
      }),
  )
  // An effect and not a render-time call: on a switch the cleanup below must still find the OLD camera.
  useEffect(() => {
    recorder.follow({
      deviceId: input.deviceId,
      context: () => liveOpenContextOf(input),
      stopPage: () => player.current?.measureGesture(null),
    })
  })
  useEffect(() => () => recorder.end('closed'), [deviceId, recorder])
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') recorder.end('backgrounded')
    })
    return () => sub.remove()
  }, [recorder])
  return recorder
}
