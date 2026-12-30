/**
 * timeline-gesture-watch — tells the app what became of ONE timeline gesture (planning#1368).
 *
 * The app names the gesture (`measureGesture`) right before the command that belongs to it; the meaning of each step
 * posted here is in `src/live/timeline-gesture-report.ts`, and the app writes the line. With no gesture named this
 * keeps no frame callback and posts nothing.
 *
 * ## Which frame is the asked one
 *
 * Live, stills and playback are one track, so frames of the previous place are still being drawn when the hub has
 * already moved. The hub stamps each `position` with the media time of the frame it is about, and the frame callback
 * gives the media time of the frame drawn: a frame before the stamp is the old place, at the stamp the asked one,
 * after it the recording moving. The two travel apart, so a frame can be drawn just before its stamp arrives; the last
 * frame drawn is kept for that.
 *
 * ## Whose answer it is
 *
 * The hub answers every seek with `loading`, also one that a newer seek replaced. The answers owed to seeks sent
 * before this gesture are counted off first, so theirs is not taken for its own.
 */
import { rtpDelta } from '@dominevo/ui-library/playback'

import {
  TIMELINE_GESTURE_MESSAGE,
  type FollowTally,
  type GestureSignal,
  type PageEnding,
  type TimelineGestureReport,
} from '../../../src/live/timeline-gesture-report'

/** An answer still owed after this long is not coming: the connection it was sent on is gone. */
export const ANSWER_OWED_MS = 5_000

/** The part of a video element the drawn frames are read from. */
export interface GestureVideo {
  requestVideoFrameCallback?(cb: (now: number, metadata?: { readonly rtpTimestamp?: number }) => void): number
  cancelVideoFrameCallback?(handle: number): void
}

export interface TimelineGestureWatchDeps {
  readonly deviceId: number
  /** Milliseconds since the page's navigation (`performance.now`). */
  readonly pageNow: () => number
  /** The picture is in the system's small window. */
  readonly inPip: (video: GestureVideo | null) => boolean
  /** `false`: this player names a picture when it is on the screen, and its frames carry no stamp to look for. */
  readonly readsFrames?: () => boolean
  readonly post: (report: TimelineGestureReport) => void
}

interface SentSeek {
  readonly seek: number
  readonly atMs: number
}

interface DrawnFrame {
  readonly atMs: number
  readonly stamp: number | null
}

/** Where the hub put the player for this gesture: `asked` until it starts over, then until it names the frame. */
type Landing =
  | { readonly at: 'asked'; readonly seek: number }
  | { readonly at: 'loading' }
  | { readonly at: 'ready'; readonly paused: boolean }
  /** `stamp` null: the hub, or the browser, stamps nothing. */
  | { readonly at: 'named'; readonly paused: boolean; readonly stamp: number | null; readonly drawn: boolean }

interface Gesture {
  readonly id: string
  /** The hub's first still of this drag: every frame from there on is one of its pictures. */
  readonly firstStill: { readonly stamp: number | null } | null
  readonly dragging: boolean
  readonly waitingSinceMs: number | null
  readonly waits: readonly number[]
  readonly pictures: number
  readonly pictureSaid: boolean
  readonly landing: Landing | null
  readonly lastFrame: DrawnFrame | null
}

const newGesture = (id: string): Gesture => ({
  id,
  firstStill: null,
  dragging: false,
  waitingSinceMs: null,
  waits: [],
  pictures: 0,
  pictureSaid: false,
  landing: null,
  lastFrame: null,
})

/** The picture is in the system's small window, by either of the two ways a browser has of saying it. */
export function isInPictureInPicture(video: GestureVideo | null): boolean {
  if (document.pictureInPictureElement != null) return true
  return video !== null && Reflect.get(video, 'webkitPresentationMode') === 'picture-in-picture'
}

const PLAYS: ReadonlySet<string> = new Set(['playRecorded', 'seek', 'scrubCommit'])
const TAKES_AWAY: ReadonlySet<string> = new Set(['goLive', 'stepFrame', 'playClip'])

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  const upper = sorted[middle] ?? 0
  return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? upper) + upper) / 2
}

export class TimelineGestureWatch {
  private gesture: Gesture | null = null
  private element: GestureVideo | null = null
  private seeks = 0
  /** Every seek whose `loading` has not come yet, this gesture's or not. */
  private owed: readonly SentSeek[] = []
  private frames: { readonly video: GestureVideo; readonly handle: number } | null = null

  constructor(private readonly deps: TimelineGestureWatchDeps) {}

  /** The commands that follow belong to gesture `id`; `null` when the app has closed it. */
  announce(id: string | null): void {
    if (id !== null && this.gesture?.id === id) return
    this.stop()
    if (id === null) return
    this.gesture = newGesture(id)
    this.post({ step: 'taken' })
    if (this.deps.inPip(this.element)) this.end('pip')
    else this.watchFrames()
  }

  /** The element the frames are drawn in; `null` while there is none. */
  video(element: GestureVideo | null): void {
    this.stopFrames()
    this.element = element
    this.watchFrames()
  }

  /** The command found no session to take it. */
  failed(): void {
    this.end('failed')
  }

  /** A new connection. It owes no answer, and it only knows of the gesture when it takes over the move still held. */
  reconnected(carriesTheMove: boolean): void {
    this.owed = []
    if (!carriesTheMove) this.end('failed')
  }

  /** A message left for the hub. */
  wire(t: unknown): void {
    if (typeof t !== 'string') return
    const nowMs = this.deps.pageNow()
    if (PLAYS.has(t)) {
      this.seeks += 1
      this.owed = [...this.owed, { seek: this.seeks, atMs: nowMs }]
    }
    const { gesture } = this
    if (gesture === null) return
    if (TAKES_AWAY.has(t)) this.end('superseded')
    else if (t === 'scrubStart') this.set({ dragging: true })
    else if (t === 'scrubTo') this.set({ dragging: true, waitingSinceMs: gesture.waitingSinceMs ?? nowMs })
    else if (PLAYS.has(t)) {
      if (gesture.dragging) this.post({ step: 'released', follow: this.follow(gesture, nowMs) }, nowMs)
      // A second one (the climb to a better profile) lands again: only its own frames can say it moves.
      this.set({ dragging: false, landing: { at: 'asked', seek: this.seeks } })
    }
  }

  /** The hub said what the player is doing. */
  state(state: string): void {
    if (state === 'loading') this.answered()
    const landing = this.gesture?.landing ?? null
    if (state === 'error') {
      if (landing?.at !== 'asked') this.end('failed')
      return
    }
    if (landing === null || landing.at === 'asked') return
    if (state === 'gap' || state === 'ended') this.end('gap')
    else if (state !== 'playing' && state !== 'paused') return
    else if (landing.at !== 'named') this.set({ landing: { at: 'ready', paused: state === 'paused' } })
    else if (state === 'paused' && landing.drawn) this.finish({ step: 'held' })
    else this.set({ landing: { ...landing, paused: state === 'paused' } })
  }

  /** The hub named a frame by its media time (`null`: it stamped nothing); `pushed` when it is a still of a drag. */
  position(stamp: number | null, pushed: boolean): void {
    const { gesture } = this
    if (gesture === null) return
    if (gesture.dragging) {
      // Nothing new to draw for that movement: it is inside the frame already shown.
      if (!pushed && stamp === null) this.set({ waitingSinceMs: null })
      if (!pushed) return
      const first = gesture.firstStill === null
      if (first) this.set({ firstStill: { stamp } })
      if (!this.canSeeFrames()) this.still({ atMs: this.deps.pageNow(), stamp }, 'position')
      else if (first) this.drawnBefore(gesture.lastFrame, stamp)
      return
    }
    if (gesture.landing?.at !== 'ready') return
    this.set({ landing: { at: 'named', paused: gesture.landing.paused, stamp, drawn: false } })
    if (this.canSeeFrames()) return this.drawnBefore(gesture.lastFrame, stamp)
    this.picture(this.deps.pageNow(), 'position')
    if (gesture.landing.paused) this.finish({ step: 'held' })
    else this.finish({ step: 'moving', signal: 'position' })
  }

  dispose(): void {
    this.stop()
  }

  private set(change: Partial<Gesture>): void {
    if (this.gesture !== null) this.gesture = { ...this.gesture, ...change }
  }

  private post(body: PostedBody, pageMs = this.deps.pageNow()): void {
    if (this.gesture === null) return
    const base = { type: TIMELINE_GESTURE_MESSAGE, gesture: this.gesture.id, deviceId: this.deps.deviceId, pageMs } as const
    this.deps.post({ ...base, ...body })
  }

  private finish(body: PostedBody, pageMs?: number): void {
    this.post(body, pageMs)
    this.stop()
  }

  private end(reason: PageEnding): void {
    this.finish({ step: 'ended', reason })
  }

  private stop(): void {
    this.gesture = null
    this.stopFrames()
  }

  private stopFrames(): void {
    if (this.frames !== null) this.frames.video.cancelVideoFrameCallback?.(this.frames.handle)
    this.frames = null
  }

  /** `loading`: the oldest seek still owed one has its answer. */
  private answered(): void {
    const landing = this.gesture?.landing ?? null
    const nowMs = this.deps.pageNow()
    const [answeredSeek, ...rest] = this.owed.filter((sent) => nowMs - sent.atMs <= ANSWER_OWED_MS)
    this.owed = rest
    if (landing === null) return
    if (landing.at === 'asked' && answeredSeek !== undefined && answeredSeek.seek < landing.seek) return
    this.set({ landing: { at: 'loading' } })
  }

  private canSeeFrames(): boolean {
    return this.deps.readsFrames?.() !== false && typeof this.element?.requestVideoFrameCallback === 'function'
  }

  private watchFrames(): void {
    const video = this.element
    if (this.gesture === null || !video?.requestVideoFrameCallback || !this.canSeeFrames()) return
    const handle = video.requestVideoFrameCallback((_now, metadata) => {
      this.frames = null
      this.frameDrawn({ atMs: this.deps.pageNow(), stamp: metadata?.rtpTimestamp ?? null })
      this.watchFrames()
    })
    this.frames = { video, handle }
  }

  /** The frame the hub has just named may be the last one drawn. Without stamps nothing says so. */
  private drawnBefore(frame: DrawnFrame | null, stamp: number | null): void {
    if (frame !== null && frame.stamp !== null && stamp !== null && rtpDelta(stamp, frame.stamp) >= 0) this.frameDrawn(frame)
  }

  private frameDrawn(frame: DrawnFrame): void {
    const { gesture } = this
    if (gesture === null) return
    if (this.deps.inPip(this.element)) return this.end('pip')
    this.set({ lastFrame: frame })
    if (gesture.dragging) {
      const signal = gesture.firstStill === null ? null : shows(gesture.firstStill.stamp, frame)
      if (signal !== null) this.still(frame, signal)
      return
    }
    if (gesture.landing?.at !== 'named') return
    const { landing } = gesture
    const signal = shows(landing.stamp, frame)
    if (signal === null) return
    this.picture(frame.atMs, signal)
    if (landing.paused) return this.finish({ step: 'held' }, frame.atMs)
    // Past the named frame the recording runs; without stamps the second frame is the first proof of it.
    const past = signal === 'frame' ? landing.stamp !== frame.stamp : landing.drawn
    if (past) this.finish({ step: 'moving', signal }, frame.atMs)
    else this.set({ landing: { ...landing, drawn: true } })
  }

  /** One more picture of the drag. */
  private still(frame: DrawnFrame, signal: GestureSignal): void {
    const { gesture } = this
    if (gesture === null) return
    const { waitingSinceMs } = gesture
    this.picture(frame.atMs, signal)
    this.set({
      pictures: gesture.pictures + 1,
      waits: waitingSinceMs === null ? gesture.waits : [...gesture.waits, Math.max(0, frame.atMs - waitingSinceMs)],
      waitingSinceMs: null,
    })
  }

  private picture(atMs: number, signal: GestureSignal): void {
    if (this.gesture === null || this.gesture.pictureSaid) return
    this.set({ pictureSaid: true })
    this.post({ step: 'picture', signal }, atMs)
  }

  private follow(gesture: Gesture, nowMs: number): FollowTally {
    const open = gesture.waitingSinceMs === null ? [] : [nowMs - gesture.waitingSinceMs]
    const all = [...gesture.waits, ...open]
    return {
      pictures: gesture.pictures,
      longestWaitMs: all.length === 0 ? null : Math.max(...all),
      medianWaitMs: median(gesture.waits),
    }
  }
}

type PostedBody =
  | { readonly step: 'taken' | 'held' }
  | { readonly step: 'picture' | 'moving'; readonly signal: GestureSignal }
  | { readonly step: 'released'; readonly follow: FollowTally }
  | { readonly step: 'ended'; readonly reason: PageEnding }

/** What says `frame` is at or after the one the hub stamped; `null` when it is before it. */
function shows(stamp: number | null, frame: DrawnFrame): GestureSignal | null {
  if (stamp === null || frame.stamp === null) return 'next'
  return rtpDelta(stamp, frame.stamp) >= 0 ? 'frame' : null
}
