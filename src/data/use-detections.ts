/**
 * useDetections — live object-detection overlay feed for one camera.
 *
 * Subscribes to the system live-event bus for `detection.result` events (the
 * pipeline emits these; the `native-object-detection` cap does NOT carry
 * coordinates), filters to the target device, and exposes the latest frame's
 * boxes normalized to 0..1. The state auto-clears after a short idle window so
 * stale boxes fade when motion ends.
 *
 * Wire shape: the live `detection.result` payload is `data.frame =
 * { width, height, detections: ObjectDetection[] }`, where each detection is
 * `{ macroClass|class, score, bbox: { x, y, width, height } }` in PIXEL
 * coordinates (the admin-ui `DetectionCanvas` divides by frame width/height).
 * The SDK's `DetectionData` shape (`{ label, boundingBox: {x1,y1,x2,y2} }`) is
 * the NVR event-attached shape — NOT this live frame. We narrow defensively to
 * accept either box form and emit a single normalized 0..1 box.
 *
 * A second, parallel subscription listens for `pipeline-analytics.frame-tracked`
 * — the post-analysis addon's enriched re-injection carrying recognized names
 * (`labels[0].label`) and detail (face/plate) boxes tagged `kind: 'detail'`,
 * matched on `data.deviceId` (the event source is the addon, not the device).
 * While an enriched frame is fresh, the raw `detection.result` handler defers
 * to it so plain boxes don't clobber names. The suppression window reuses
 * `DETECTION_FADE_MS` itself (`shouldSuppressRaw`) — there is deliberately no
 * second "hold" constant. A separate, longer hold would let the enriched
 * display fade at `DETECTION_FADE_MS` while raw events stayed suppressed
 * past that point, producing a blank overlay gap until the hold expired.
 * Sharing one constant makes raw fallback resume exactly when the enriched
 * boxes fade, by construction.
 *
 * The window is not the whole gate: both planes carry their SOURCE frame's
 * timestamp, and a raw frame NEWER than the enriched one on screen is accepted
 * immediately. Post-analysis re-injects the frame it finished, so a lagging or
 * stalled enrichment plane would otherwise re-arm the window with every late
 * arrival and freeze the survivor boxes on an old frame — while the discarded
 * ghosts, which never pass this gate, kept tracking the subject. Same picture,
 * two layers, seconds apart.
 *
 * The subscription is torn down on unmount / deviceId change / disable — the
 * `subscribeEvent` helper returns an unsubscribe fn we always call on cleanup.
 */
import { useEffect, useRef, useState } from 'react'
import { useConnection } from '../connection/ConnectionProvider.js'
import {
  DETECTION_CATEGORY,
  DETECTION_FADE_MS,
  FRAME_TRACKED_CATEGORY,
  parseDetectionEvent,
  parseFrameTrackedEvent,
  shouldSuppressRaw,
  type DetectionState,
} from './detection-feed.js'

const EMPTY: DetectionState = { boxes: [], frameWidth: 0, frameHeight: 0 }

/**
 * Subscribe to live detections for `deviceId`. When `enabled` is false (toggle
 * off), no subscription is opened and the returned state stays empty.
 */
export function useDetections(deviceId: number, enabled: boolean): DetectionState {
  const { controller, state: connState } = useConnection()
  const [state, setState] = useState<DetectionState>(EMPTY)
  const fadeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    if (!enabled || connState !== 'connected') {
      setState(EMPTY)
      return
    }

    const system = controller.getSystem()
    if (!system) return

    const clearFade = (): void => {
      if (fadeTimer.current) clearTimeout(fadeTimer.current)
      fadeTimer.current = undefined
    }

    // Reset per-subscription. While enriched frames stay fresh (per
    // shouldSuppressRaw / DETECTION_FADE_MS) the raw handler below defers to
    // them, so a stale unenriched frame never clobbers names/detail boxes
    // mid-hold and raw resumes exactly when the enriched display would fade.
    // The enriched frame's OWN stamp is kept beside its arrival time: a raw
    // frame newer than what is on screen is accepted immediately, so a lagging
    // or stalled post-analysis plane can no longer freeze the survivor boxes
    // while the discarded ghosts keep moving.
    const lastEnrichedAt = { current: 0 }
    const lastEnrichedFrameAt = { current: 0 }

    const unsubscribe = system.subscribeEvent(DETECTION_CATEGORY, (event: unknown) => {
      const parsed = parseDetectionEvent(event)
      if (!parsed) return
      // `source.id` may be string or number across providers; compare loosely.
      if (Number(parsed.sourceId) !== deviceId) return
      if (
        shouldSuppressRaw({
          lastEnrichedAtMs: lastEnrichedAt.current,
          lastEnrichedFrameMs: lastEnrichedFrameAt.current,
          rawFrameMs: parsed.timestamp,
          nowMs: Date.now(),
        })
      ) {
        return
      }

      setState({ boxes: parsed.boxes, frameWidth: parsed.width, frameHeight: parsed.height })

      clearFade()
      fadeTimer.current = setTimeout(() => setState(EMPTY), DETECTION_FADE_MS)
    })

    const unsubscribeEnriched = system.subscribeEvent(FRAME_TRACKED_CATEGORY, (event: unknown) => {
      const parsed = parseFrameTrackedEvent(event)
      if (!parsed || parsed.deviceId !== deviceId) return
      if (parsed.boxes.length === 0) return
      lastEnrichedAt.current = Date.now()
      lastEnrichedFrameAt.current = parsed.timestamp
      setState({ boxes: parsed.boxes, frameWidth: parsed.width, frameHeight: parsed.height })
      clearFade()
      fadeTimer.current = setTimeout(() => setState(EMPTY), DETECTION_FADE_MS)
    })

    return () => {
      unsubscribe()
      unsubscribeEnriched()
      clearFade()
      setState(EMPTY)
    }
  }, [controller, connState, deviceId, enabled])

  return state
}
