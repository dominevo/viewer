/**
 * playback-window-read — one stored-track window for the playback overlays.
 *
 * `listTracks` filters `since` / `until` on a track's FIRSTSEEN and returns
 * newest first under a row limit. So a track alive at time t was born at or
 * before t, and the window reaches back {@link OVERLAY_LOOKBACK_MS} to catch
 * the ones that began earlier; aliveness itself is tested client-side
 * (`firstSeen <= t <= lastSeen`). `listRecentTracks` filters on lastSeen but
 * pages by an opaque cursor across cameras; this is one camera and one page,
 * so `listTracks` is the smaller fit.
 */
/**
 * The read is PURE over an injected `WindowQuery`: the app's host adapts
 * `capQuery` to it, the embed adapts its own tRPC client — one window mechanism
 * for both, no connection helper imported here.
 */
/** Same bound as the app's bulk reads (`BULK_QUERY_DEADLINE_MS`). */
const WINDOW_DEADLINE_MS = 30_000

export interface WindowQueryOptions {
  readonly deadlineMs: number
  /** Propagate a failure instead of answering null. */
  readonly rethrow?: boolean
}

/** One `<cap>.<method>.query(input)`; null = the hub has no such cap. */
export type WindowQuery = (
  cap: string,
  method: string,
  input: object,
  options: WindowQueryOptions,
) => Promise<unknown>
import {
  AUDIO_LEVEL_HISTORY_KEY,
  AUDIO_HOLD_MS,
  frameAt,
  normalizeTracks,
  parseAudioSeries,
  parseMotionEvents,
  resolveCoverage,
  type AudioSeries,
  type OverlayTrack,
  type StoredMotionEpisode,
  type PlaybackOverlayFrame,
} from './playback-overlay-source.js'

/** Width of the firstSeen window. */
export const OVERLAY_WINDOW_MS = 60_000
/** How far before the window a still-alive track may have begun. A track
 *  longer than this is missed — a bound, not a fact about the camera. */
export const OVERLAY_LOOKBACK_MS = 600_000
/** The next window is read this early, so the one on screen still covers the
 *  playback time while it loads. */
export const OVERLAY_PREFETCH_MS = 10_000
/** Row limit of the window read; a full answer is treated as truncated. */
export const WINDOW_TRACK_LIMIT = 500
/** Row limit of the motion-episode read; a full answer is not trusted. */
export const WINDOW_MOTION_LIMIT = 200

export interface WindowRead {
  /** The camera this window belongs to. */
  readonly deviceId: number
  readonly validFrom: number
  readonly validTo: number
  readonly tracks: readonly OverlayTrack[]
  readonly windowTracks: number
  readonly truncated: boolean
  readonly probeTracks: number
  /** The stored audio level over the window; null = the read did not answer or
   *  held no point (unknown — never silence). */
  readonly audio: AudioSeries | null
  /** The stored motion episodes; null = the read did not answer or hit its row
   *  limit (the tracks' spans stand in). */
  readonly motion: readonly StoredMotionEpisode[] | null
}

/** The window block a playback time reads (an early switch, see PREFETCH). */
export function windowStartFor(t: number): number {
  return Math.floor((t + OVERLAY_PREFETCH_MS) / OVERLAY_WINDOW_MS) * OVERLAY_WINDOW_MS
}

export function windowCovers(read: WindowRead, t: number): boolean {
  return t >= read.validFrom && t <= read.validTo
}

/** The previous window may stand in while the next loads only for the SAME
 *  camera and only while it still covers `t`. */
export function keepPreviousWindow(
  previous: WindowRead | undefined,
  deviceId: number,
  t: number | null,
): WindowRead | undefined {
  return previous !== undefined && t !== null && previous.deviceId === deviceId && windowCovers(previous, t)
    ? previous
    : undefined
}

function rows(raw: unknown): readonly unknown[] {
  if (!Array.isArray(raw)) throw new Error('listTracks did not answer')
  return raw
}

/** Reads one window. Throws when either read fails or does not answer. */
export async function readPlaybackWindow(
  query: WindowQuery,
  deviceId: number,
  block: number,
): Promise<WindowRead> {
  const opts = { deadlineMs: WINDOW_DEADLINE_MS, rethrow: true }
  const until = block + OVERLAY_WINDOW_MS
  // The audio level and the motion episodes are reads of their own: when one of
  // them fails the window still draws the tracks, and that overlay is unknown.
  const soft = { deadlineMs: WINDOW_DEADLINE_MS }
  const [windowRaw, probeRaw, audioRaw, motionRaw] = await Promise.all([
    query(
      'pipelineAnalytics',
      'listTracks',
      { deviceId, since: block - OVERLAY_LOOKBACK_MS, until, limit: WINDOW_TRACK_LIMIT, projection: 'full' },
      opts,
    ),
    query(
      'pipelineAnalytics',
      'listTracks',
      { deviceId, until, limit: 1, projection: 'slim' },
      opts,
    ),
    query(
      'deviceHistory',
      'query',
      {
        deviceId,
        key: AUDIO_LEVEL_HISTORY_KEY,
        from: block - OVERLAY_PREFETCH_MS - AUDIO_HOLD_MS,
        to: until,
        resolution: 'auto',
      },
      soft,
    ),
    query(
      'pipelineAnalytics',
      'getMotionEvents',
      { deviceId, since: block - OVERLAY_LOOKBACK_MS, until, limit: WINDOW_MOTION_LIMIT },
      soft,
    ),
  ])
  const motionRows = Array.isArray(motionRaw) && motionRaw.length >= WINDOW_MOTION_LIMIT ? null : motionRaw
  const windowRows = rows(windowRaw)
  return {
    deviceId,
    validFrom: block - OVERLAY_PREFETCH_MS,
    validTo: until,
    tracks: normalizeTracks(windowRows),
    windowTracks: windowRows.length,
    truncated: windowRows.length >= WINDOW_TRACK_LIMIT,
    probeTracks: rows(probeRaw).length,
    audio: parseAudioSeries(audioRaw),
    motion: parseMotionEvents(motionRows, Date.now()),
  }
}

/** What the overlays draw at `t` from a window read (or none yet). */
export function frameFromWindow(read: WindowRead | undefined, t: number): PlaybackOverlayFrame {
  if (read === undefined || !windowCovers(read, t)) return { availability: 'unknown' }
  const coverage = resolveCoverage({
    answered: true,
    windowTracks: read.windowTracks,
    probeTracks: read.probeTracks,
    truncated: read.truncated,
  })
  return frameAt({ tracks: read.tracks, coverage, audio: read.audio, motion: read.motion }, t)
}
