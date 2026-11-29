/**
 * overlay-playback — the embed's own source for the recorded-playback
 * indicators (occupancy, audio level, motion).
 *
 * The embed does NOT receive values from its host. It reads the SAME stored
 * tracks / audio history / motion episodes from the hub over its own
 * connection and evaluates the SAME pure source the app uses
 * (`src/playback-overlay`) at ITS OWN presented clock — the frame the browser
 * is showing — so a scrub cannot desynchronise indicators from the picture.
 */
import {
  clockAt,
  clockPresented,
  clockReport,
  clockSeek,
  clockSetPaused,
  clockSetRate,
  initialClock,
  type PlaybackClock,
} from '../../../src/playback-overlay/playback-clock'
import type { WindowQuery } from '../../../src/playback-overlay/playback-window-read'

/**
 * The embed's `WindowQuery`: `<cap>.<method>.query(input)` on its own tRPC
 * client. A cap the hub does not have answers null (an absent feature is a
 * real answer); a failure or a missed deadline throws when `rethrow`, else
 * answers null.
 */
export function embedWindowQuery(client: unknown): WindowQuery {
  return async (cap, method, input, options) => {
    const router = typeof client === 'object' || typeof client === 'function' ? Reflect.get(client ?? {}, cap) : undefined
    const proc = router === undefined || router === null ? undefined : Reflect.get(router, method)
    const run = proc === undefined || proc === null ? undefined : Reflect.get(proc, 'query')
    if (typeof run !== 'function') return null
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${cap}.${method} missed its deadline`)), options.deadlineMs)
    })
    try {
      return await Promise.race([Promise.resolve(run.call(proc, input)), deadline])
    } catch (err) {
      if (options.rethrow === true) throw err
      return null
    } finally {
      clearTimeout(timer)
    }
  }
}

/** Server playback states as the page learns them (`recorded-track-session`). */
export type FeedState = 'live' | 'loading' | 'playing' | 'paused' | 'gap' | 'ended' | 'error'

/**
 * The recorded playhead the embed itself observes: the hub's send cursor
 * (`position`), the frame actually presented, a seek, the rate and the
 * server state. Immutable; every method returns the next feed.
 */
export interface PlaybackFeed {
  readonly state: FeedState
  readonly clock: PlaybackClock
}

export const INITIAL_FEED: PlaybackFeed = { state: 'live', clock: initialClock }

/** Recorded playback = anything but the live edge (the overlays then follow the stored source). */
export function feedIsRecorded(feed: PlaybackFeed): boolean {
  return feed.state !== 'live'
}

export function feedState(feed: PlaybackFeed, state: FeedState, wall: number): PlaybackFeed {
  // Back to the live edge forgets the clock: the next recorded entry starts clean.
  if (state === 'live') return INITIAL_FEED
  return { state, clock: clockSetPaused(feed.clock, state === 'paused', wall) }
}

export function feedPosition(feed: PlaybackFeed, epochMs: number, wall: number): PlaybackFeed {
  return { ...feed, clock: clockReport(feed.clock, epochMs, wall) }
}

export function feedPresented(feed: PlaybackFeed, epochMs: number, wall: number): PlaybackFeed {
  return { ...feed, clock: clockPresented(feed.clock, epochMs, wall) }
}

export function feedSeek(feed: PlaybackFeed, epochMs: number, wall: number): PlaybackFeed {
  return { ...feed, clock: clockSeek(feed.clock, epochMs, wall) }
}

export function feedRate(feed: PlaybackFeed, rate: number, wall: number): PlaybackFeed {
  return { ...feed, clock: clockSetRate(feed.clock, rate, wall) }
}

/** The recorded instant on screen at `wall`; null off the recorded path or before the first report. */
export function feedAt(feed: PlaybackFeed, wall: number): number | null {
  return feedIsRecorded(feed) ? clockAt(feed.clock, wall) : null
}
