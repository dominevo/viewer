/**
 * useOverlayPlayback — the recorded-playback frame for the overlay component:
 * the shared pure source (`src/playback-overlay`) evaluated at the embed's own
 * presented clock, over windows read from the hub on the embed's connection.
 * `frame` is undefined on the live edge (the live feeds draw instead).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { System } from '@dominevo/sdk'
import {
  frameFromWindow,
  keepPreviousWindow,
  readPlaybackWindow,
  windowStartFor,
  type WindowRead,
} from '../../../src/playback-overlay/playback-window-read'
import {
  AUDIO_LEVEL_HISTORY_KEY,
  AUDIO_MAX_POINTS,
  createAudioRangeReader,
  levelAt,
  type AudioRange,
} from '../../../src/playback-overlay/audio-range'
import type { RecordedPlaybackFrame } from '../embed/overlay-view'
import {
  INITIAL_FEED,
  embedWindowQuery,
  feedAt,
  feedIsRecorded,
  feedPosition,
  feedPresented,
  feedRate,
  feedSeek,
  feedState,
  type FeedState,
} from './overlay-playback'

/** Same bound as the window reads. */
const AUDIO_DEADLINE_MS = 30_000
/** How often the interpolated playhead is re-read. */
const TICK_MS = 200

export interface OverlayPlaybackFeedApi {
  readonly state: (state: FeedState) => void
  readonly position: (epochMs: number) => void
  readonly presented: (epochMs: number) => void
  readonly seek: (epochMs: number) => void
  readonly rate: (rate: number) => void
}

export interface OverlayPlayback {
  /** Undefined on the live edge. */
  readonly frame: RecordedPlaybackFrame | undefined
  readonly feed: OverlayPlaybackFeedApi
}

export function useOverlayPlayback(system: System, deviceId: number): OverlayPlayback {
  const feedRef = useRef(INITIAL_FEED)
  const [recorded, setRecorded] = useState(false)
  const [t, setT] = useState<number | null>(null)
  const [read, setRead] = useState<WindowRead | undefined>(undefined)

  const feed = useMemo<OverlayPlaybackFeedApi>(() => {
    const apply = (next: (f: typeof INITIAL_FEED) => typeof INITIAL_FEED): void => {
      feedRef.current = next(feedRef.current)
      setRecorded(feedIsRecorded(feedRef.current))
      setT(feedAt(feedRef.current, Date.now()))
    }
    return {
      state: (s) => apply((f) => feedState(f, s, Date.now())),
      position: (ms) => apply((f) => feedPosition(f, ms, Date.now())),
      presented: (ms) => apply((f) => feedPresented(f, ms, Date.now())),
      seek: (ms) => apply((f) => feedSeek(f, ms, Date.now())),
      rate: (r) => apply((f) => feedRate(f, r, Date.now())),
    }
  }, [])

  // The playhead runs between the hub's ticks, on the embed's own clock.
  useEffect(() => {
    if (!recorded) return
    const id = setInterval(() => setT(feedAt(feedRef.current, Date.now())), TICK_MS)
    return () => clearInterval(id)
  }, [recorded])

  // Another camera, or the live edge: forget the window.
  useEffect(() => {
    setRead(undefined)
  }, [deviceId, recorded])

  const block = recorded && t !== null ? windowStartFor(t) : null
  // One read per block; the previous window keeps serving while it still covers
  // the playhead (`keepPreviousWindow`). Only `block` re-arms the read.
  useEffect(() => {
    if (block === null) return
    let cancelled = false
    readPlaybackWindow(embedWindowQuery(system.trpcClient), deviceId, block)
      .then((next) => {
        if (!cancelled) setRead(next)
      })
      .catch(() => {
        // An unreadable window is "unknown" (nothing draws), never "empty".
        if (!cancelled) setRead(undefined)
      })
    return () => {
      cancelled = true
    }
  }, [system, deviceId, block])

  // The audio level has its own held range: it stays through a scrub and is
  // renewed before its edge (`audio-range`).
  const [audio, setAudio] = useState<AudioRange | null>(null)
  const audioReader = useMemo(() => {
    const query = embedWindowQuery(system.trpcClient)
    return createAudioRangeReader({
      now: () => Date.now(),
      onChange: setAudio,
      read: (id, from, to) =>
        query(
          'deviceHistory',
          'query',
          { deviceId: id, key: AUDIO_LEVEL_HISTORY_KEY, from, to, resolution: 'auto', maxPoints: AUDIO_MAX_POINTS },
          { deadlineMs: AUDIO_DEADLINE_MS, rethrow: true },
        ),
    })
  }, [system])
  useEffect(() => () => audioReader.reset(), [audioReader, recorded])
  useEffect(() => {
    if (recorded && t !== null) audioReader.want(deviceId, t)
  }, [audioReader, recorded, deviceId, t])

  const frame = useMemo<RecordedPlaybackFrame | undefined>(() => {
    if (!recorded) return undefined
    if (t === null) return { availability: 'unknown', audioDbfs: null }
    return {
      ...frameFromWindow(keepPreviousWindow(read, deviceId, t), t),
      audioDbfs: levelAt(audio, deviceId, t),
    }
  }, [recorded, t, read, audio, deviceId])

  return { frame, feed }
}
