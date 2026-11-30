/**
 * box-feeds — the LIVE hub feeds behind the picture layers of `TileBoxLayers`.
 *
 * Each hook opens its subscriptions only while its layer is drawn (the layer's
 * component is mounted by `TileBoxLayers` per layer), so a camera whose
 * operator switched `discarded` off listens to nothing for it. Parsing is the
 * app's own pure code (`src/data/detection-feed`, `discarded-feed`,
 * `occupancy`) — the embed never keeps a second reading of a frame — and the
 * fade windows are the app's (`DETECTION_FADE_MS`): a layer empties when its
 * feed goes quiet instead of freezing on the last frame.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLiveEvent } from '@dominevo/ui-library'
import type { System } from '@dominevo/sdk'
import { EventCategory } from '@dominevo/types/enums'
import {
  DETECTION_CATEGORY,
  DETECTION_FADE_MS,
  FRAME_TRACKED_CATEGORY,
  parseDetectionEvent,
  parseFrameTrackedEvent,
  shouldSuppressRaw,
  type DetectionBox,
} from '../../../src/data/detection-feed'
import {
  DISCARDED_CATEGORY,
  EMPTY_DISCARDED,
  PIPELINE_TRACE_CATEGORY,
  parseDiscardedEvent,
  parseTraceEvent,
  type DiscardedState,
} from '../../../src/data/discarded-feed'
import { toCameraOccupancy, type StationaryOverlayObject } from '../../../src/data/occupancy'
import {
  composeMotionBoxes,
  parseMotionRegions,
  parseMotionZonesRaw,
  type TileMotionBox,
  type TileMotionRegion,
} from '../embed/tile-overlays'

/** Milliseconds a motion region set survives without a fresh analysis frame. */
const REGIONS_FADE_MS = 1200
/** The parked set is re-read this often as a backstop to its change event. */
const STATIONARY_RECONCILE_MS = 300_000

const NO_BOXES: readonly DetectionBox[] = []
const NO_REGIONS: readonly TileMotionBox[] = []
const NO_STATIONARY: readonly StationaryOverlayObject[] = []
const NO_AREAS: readonly TileMotionRegion[] = []
const NO_TRACE: DiscardedState['trace'] = null

/** A value that empties itself `ms` after it was last set. */
function useFading<T>(empty: T, ms: number, deviceId: number): readonly [T, (next: T) => void] {
  const [value, setValue] = useState<T>(empty)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const set = useCallback(
    (next: T): void => {
      setValue(next)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setValue(empty), ms)
    },
    [empty, ms],
  )
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
      setValue(empty)
    },
    [deviceId, empty],
  )
  return [value, set]
}

/** The live detection boxes: enriched frames (names, detail boxes) win while
 *  they are fresh, raw frames fill in when the enriched plane stalls. */
export function useLiveDetections(deviceId: number): readonly DetectionBox[] {
  const [boxes, setBoxes] = useFading<readonly DetectionBox[]>(NO_BOXES, DETECTION_FADE_MS, deviceId)
  const lastEnrichedAt = useRef(0)
  const lastEnrichedFrameAt = useRef(0)

  useLiveEvent<unknown>(DETECTION_CATEGORY, (event) => {
    const parsed = parseDetectionEvent(event)
    if (!parsed) return
    // `source.id` may be a string or a number across providers.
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
    setBoxes(parsed.boxes)
  })

  useLiveEvent<unknown>(FRAME_TRACKED_CATEGORY, (event) => {
    const parsed = parseFrameTrackedEvent(event)
    if (!parsed || parsed.deviceId !== deviceId || parsed.boxes.length === 0) return
    lastEnrichedAt.current = Date.now()
    lastEnrichedFrameAt.current = parsed.timestamp
    setBoxes(parsed.boxes)
  })

  return boxes
}

/** The live motion regions: every changed area (raw) and the ones that passed
 *  the area bar (filtered), each fading on its own clock. */
export function useLiveMotionRegions(deviceId: number): readonly TileMotionBox[] {
  const [raw, setRaw] = useFading<readonly TileMotionRegion[]>(NO_AREAS, REGIONS_FADE_MS, deviceId)
  const [filtered, setFiltered] = useFading<readonly TileMotionRegion[]>(NO_AREAS, REGIONS_FADE_MS, deviceId)

  useLiveEvent<Record<string, unknown>>(EventCategory.MotionAnalysis, (evt) => {
    const p = evt.data
    if (!p || p.deviceId !== deviceId) return
    setFiltered(parseMotionRegions(p))
  })
  useLiveEvent<Record<string, unknown>>(EventCategory.MotionZonesRaw, (evt) => {
    const p = evt.data
    if (!p || p.deviceId !== deviceId) return
    setRaw(parseMotionZonesRaw(p))
  })

  return raw.length === 0 && filtered.length === 0 ? NO_REGIONS : composeMotionBoxes(raw, filtered)
}

export interface LiveStationary {
  readonly objects: readonly StationaryOverlayObject[]
  /** When the snapshot arrived — the "parked N min" tag is measured from it. */
  readonly at: number
}

function queryCurrentSnapshot(client: unknown, deviceId: number): Promise<unknown> | null {
  if (typeof client !== 'object' || client === null) return null
  const router = Reflect.get(client, 'zoneAnalytics')
  if (typeof router !== 'object' || router === null) return null
  const method = Reflect.get(router, 'getCurrentSnapshot')
  if (typeof method !== 'object' || method === null) return null
  const query = Reflect.get(method, 'query')
  if (typeof query !== 'function') return null
  const result: unknown = query.call(method, { deviceId })
  return result instanceof Promise ? result : Promise.resolve(result)
}

/** The parked objects: read once, re-read when the hub says the set changed. */
export function useLiveStationary(system: System, deviceId: number): LiveStationary {
  const [state, setState] = useState<LiveStationary>({ objects: NO_STATIONARY, at: 0 })
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    let cancelled = false
    const pending = queryCurrentSnapshot(system.trpcClient, deviceId)
    // A hub without the cap is a camera with no parked set, not an error.
    if (pending === null) return
    void pending
      .then((raw) => {
        if (cancelled) return
        setState({ objects: toCameraOccupancy(raw)?.stationaryObjects ?? NO_STATIONARY, at: Date.now() })
      })
      .catch(() => {
        // A read that failed leaves what is on screen; the next change or the
        // reconcile asks again.
      })
    return () => {
      cancelled = true
    }
  }, [system, deviceId, nonce])

  useEffect(() => {
    const timer = setInterval(() => setNonce((n) => n + 1), STATIONARY_RECONCILE_MS)
    return () => clearInterval(timer)
  }, [])

  useLiveEvent<Record<string, unknown>>(EventCategory.PipelineAnalyticsStationaryChanged, (evt) => {
    const id = evt.data?.deviceId
    if (id === undefined || id === deviceId) setNonce((n) => n + 1)
  })

  return state
}

/** The boxes the pipeline discarded, and the model-saw / kept trace. */
export function useLiveDiscarded(deviceId: number): DiscardedState {
  const [boxes, setBoxes] = useFading<DiscardedState>(EMPTY_DISCARDED, DETECTION_FADE_MS, deviceId)
  const [trace, setTrace] = useFading<DiscardedState['trace']>(NO_TRACE, DETECTION_FADE_MS, deviceId)

  useLiveEvent<unknown>(DISCARDED_CATEGORY, (event) => {
    const parsed = parseDiscardedEvent(event)
    if (!parsed || Number(parsed.sourceId) !== deviceId) return
    setBoxes({ ...EMPTY_DISCARDED, boxes: parsed.boxes, frameWidth: parsed.width, frameHeight: parsed.height })
  })
  useLiveEvent<unknown>(PIPELINE_TRACE_CATEGORY, (event) => {
    const parsed = parseTraceEvent(event)
    if (!parsed || parsed.deviceId !== deviceId) return
    setTrace(parsed)
  })

  return { ...boxes, trace }
}
