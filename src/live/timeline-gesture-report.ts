/**
 * timeline-gesture-report — what the player page tells its host about one timeline gesture (planning#1368).
 *
 * `{ type: 'timelineGesture', gesture, step, deviceId, pageMs, … }`, posted by
 * `embed/src/playback/timeline-gesture-watch.ts` for the gesture the host named with `measureGesture`:
 *
 *  - `taken`    the page heard the name. A page that never says it is an older one.
 *  - `picture`  the first picture of the asked place was drawn.
 *  - `released` the player was told to play from there; how the pictures followed the finger until then.
 *  - `moving`   the first frame after the asked one was drawn: the recording runs.
 *  - `held`     the asked place is drawn and the player is paused on it.
 *  - `ended`    the page stopped watching without that, and why.
 *
 * `pageMs` is a DURATION, as in `live-open-report.ts`, and everything is parsed against closed lists for the same
 * reason: no address, URL or token has a way through.
 */
import { oneOf } from './live-open-report.js'

export const TIMELINE_GESTURE_MESSAGE = 'timelineGesture'

const STEPS = ['taken', 'picture', 'released', 'moving', 'held', 'ended'] as const

/**
 * What said a frame of the asked place was on screen.
 *
 *  - `frame`    the frame callback, and the frame's own stamp says it belongs to that place.
 *  - `next`     the frame callback, but nothing was stamped: the first frame drawn after the hub's answer.
 *  - `position` no frame callback: only the hub's answer, which is ahead of the picture.
 */
const GESTURE_SIGNALS = ['frame', 'next', 'position'] as const
export type GestureSignal = (typeof GESTURE_SIGNALS)[number]

/** `gap`: nothing was recorded there. `failed`: the player or its connection. The last two are the viewer's. */
const PAGE_ENDINGS = ['gap', 'failed', 'superseded', 'pip'] as const
export type PageEnding = (typeof PAGE_ENDINGS)[number]

/** How the pictures followed the finger. A wait runs from the first movement no picture had answered to the next picture. */
export interface FollowTally {
  readonly pictures: number
  readonly longestWaitMs: number | null
  readonly medianWaitMs: number | null
}

interface ReportBase {
  readonly type: typeof TIMELINE_GESTURE_MESSAGE
  readonly gesture: string
  readonly deviceId: number
  readonly pageMs: number
}

export type TimelineGestureReport =
  | (ReportBase & { readonly step: 'taken' | 'held' })
  | (ReportBase & { readonly step: 'picture' | 'moving'; readonly signal: GestureSignal })
  | (ReportBase & { readonly step: 'released'; readonly follow: FollowTally })
  | (ReportBase & { readonly step: 'ended'; readonly reason: PageEnding })

const duration = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null

/** Validate an already-parsed page message (web `postMessage`); `null` for anything that is not a report. */
export function coerceTimelineGestureReport(data: unknown): TimelineGestureReport | null {
  if (typeof data !== 'object' || data === null) return null
  const field = (name: string): unknown => Reflect.get(data, name)
  if (field('type') !== TIMELINE_GESTURE_MESSAGE) return null
  const step = oneOf(STEPS, field('step'))
  const gesture = field('gesture')
  const deviceId = field('deviceId')
  const pageMs = field('pageMs')
  if (step === null || typeof gesture !== 'string' || typeof deviceId !== 'number') return null
  if (typeof pageMs !== 'number' || !Number.isFinite(pageMs)) return null
  const base: ReportBase = { type: TIMELINE_GESTURE_MESSAGE, gesture, deviceId, pageMs }
  switch (step) {
    case 'taken':
    case 'held':
      return { ...base, step }
    case 'picture':
    case 'moving': {
      const signal = oneOf(GESTURE_SIGNALS, field('signal'))
      return signal === null ? null : { ...base, step, signal }
    }
    case 'released': {
      const follow = field('follow')
      const part = (name: string): unknown => (typeof follow === 'object' && follow !== null ? Reflect.get(follow, name) : undefined)
      const pictures = duration(part('pictures'))
      if (pictures === null) return null
      return {
        ...base,
        step,
        follow: { pictures, longestWaitMs: duration(part('longestWaitMs')), medianWaitMs: duration(part('medianWaitMs')) },
      }
    }
    case 'ended': {
      const reason = oneOf(PAGE_ENDINGS, field('reason'))
      return reason === null ? null : { ...base, step, reason }
    }
  }
}

/** The same validator for the native host's JSON string form. */
export function parseTimelineGestureReport(raw: string): TimelineGestureReport | null {
  if (!raw.includes(`"${TIMELINE_GESTURE_MESSAGE}"`)) return null
  try {
    return coerceTimelineGestureReport(JSON.parse(raw))
  } catch {
    return null
  }
}
