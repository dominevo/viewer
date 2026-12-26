/**
 * timeline-recorder — follows the one timeline gesture a camera screen can have open (planning#1368).
 *
 * The impure half of `timeline-gesture.ts`. The screen runs every timeline call through `drag`, `release`, `tap` and
 * `goLive`, and its player sink asks `sent` for the name to give the page. The machine calls the sink synchronously, so
 * a player command made while no timeline call runs is somebody else's (a jump button, the small window, a clip): it
 * ends the open gesture and is not charged to it.
 *
 * It lives in the screen and not in the player because going live replaces the player. It keeps no timer.
 */
import type { ScrubSource } from '@dominevo/ui-library/playback'

import type { IcePath, LiveOpenReport } from './live-open-report.js'
import { NO_ICE, type LiveOpenContext } from './live-open.js'
import type { PlayerConnectionState } from './live-view-types.js'
import {
  beginTimelineGesture,
  gestureAsked,
  gestureEnding,
  gestureReleased,
  gestureReported,
  livePageReported,
  livePlayingWithoutReport,
  timelineGestureLine,
  type PlayerAsk,
  type TimelineClock,
  type TimelineGesture,
  type TimelineGestureKind,
  type TimelineGestureLine,
  type TimelineOutcome,
} from './timeline-gesture.js'
import type { TimelineGestureReport } from './timeline-gesture-report.js'
import { timelineHand } from './timeline-hand.js'

/** The camera on screen and its player. */
export interface TimelineSubject {
  readonly deviceId: number
  readonly context: () => LiveOpenContext
  /** Tell the page that the gesture it watches is over. */
  readonly stopPage: () => void
}

/** The line as written: `warmPage` as in `live:open`. */
export type TimelineLine = TimelineGestureLine & { readonly warmPage: boolean }

export interface TimelineRecorderDeps {
  readonly now: () => number
  /** False when the line would not leave the device: then no gesture is measured at all. */
  readonly enabled: () => boolean
  readonly write: (line: TimelineLine) => void
}

export class TimelineRecorder {
  private gesture: TimelineGesture | null = null
  /** A timeline call is running: what the player is told now belongs to the open gesture. */
  private calling = false
  private playerThere = true
  private playerFailed = false
  private lastState: PlayerConnectionState | null = null
  private startedOver = false
  private ice: IcePath = NO_ICE
  private warmPage = false
  private count = 0

  private subject: TimelineSubject | null = null

  constructor(private readonly deps: TimelineRecorderDeps) {}

  /** What the gestures are made on from now. An open one is ended first: its line belongs to the camera before. */
  follow(subject: TimelineSubject): void {
    this.subject = subject
  }

  /** The first movement of a drag. */
  drag(origin: ScrubSource, run: () => void): void {
    if (this.begin('drag', origin, 'move')) this.call(run)
    else run()
  }

  /** The drag is over; what the player is told now is to play from there. */
  release(run: () => void): void {
    const { gesture } = this
    const hand = timelineHand()
    if (gesture === null || gesture.kind !== 'drag' || gesture.releasedMs !== null || hand?.by === 'app') return run()
    const by = hand === null || hand.by === 'edge' ? 'finger' : hand.by
    this.gesture = gestureReleased(gesture, hand?.atMs ?? this.deps.now(), by)
    this.call(run)
    this.settle()
  }

  tap(origin: ScrubSource, run: () => void): void {
    if (!this.begin('tap', origin, 'press')) return run()
    this.call(run)
    this.settle()
  }

  goLive(run: () => void): void {
    if (!this.begin('live', null, timelineHand()?.by === 'edge' ? 'edge' : 'press')) return run()
    this.call(run)
    this.settle()
  }

  /** The player is about to be told `what`. The name to give the page with it, or `null` for nothing to measure. */
  sent(what: PlayerAsk, player: boolean): string | null {
    if (this.gesture === null) return null
    if (!this.calling) {
      this.end('superseded')
      return null
    }
    this.playerThere = player
    if (!player) return null
    this.gesture = gestureAsked(this.gesture, what, this.deps.now())
    return this.gesture.id
  }

  /** The gesture is cut short; nothing happens when none is open. */
  end(reason: 'superseded' | 'closed' | 'backgrounded' | 'pip'): void {
    this.finish(this.playerFailed && (reason === 'closed' || reason === 'superseded') ? 'failed' : reason)
  }

  pageReported(report: TimelineGestureReport): void {
    this.update((gesture) => gestureReported(gesture, report, this.deps.now()))
  }

  /** The player's `live:open` reports: the picture of a go-live, and the kind of path every gesture goes over. */
  openReported(report: LiveOpenReport): void {
    if (report.step === 'path') this.ice = report.ice
    if (report.step === 'ready') {
      this.ice = NO_ICE
      // The page this gesture was asked of is gone, and the new one never heard of it.
      if (this.gesture !== null && this.gesture.kind !== 'live') return this.finish('failed')
    }
    this.update((gesture) => livePageReported(gesture, report, this.deps.now()))
  }

  pageIs(page: 'own' | 'ready'): void {
    this.warmPage = page === 'ready'
  }

  playerState(state: PlayerConnectionState): void {
    if (state === this.lastState) return
    this.lastState = state
    if (state === 'error') this.playerFailed = true
    if (state === 'connecting') {
      this.startedOver = true
      this.ice = NO_ICE
    }
    if (state === 'playing' && this.startedOver) this.update(livePlayingWithoutReport)
  }

  private begin(kind: TimelineGestureKind, origin: ScrubSource | null, clock: TimelineClock): boolean {
    const { subject } = this
    if (subject === null || timelineHand()?.by === 'app' || !this.deps.enabled()) return false
    if (this.gesture !== null) {
      if (kind === 'live' && this.gesture.kind !== 'live') this.finish('wentLive')
      else this.end('superseded')
    }
    const atMs = this.deps.now()
    this.count += 1
    this.gesture = beginTimelineGesture({ id: `${atMs.toString(36)}-${this.count}`, deviceId: subject.deviceId, kind, origin, clock, atMs })
    this.playerThere = true
    this.playerFailed = false
    this.startedOver = false
    return true
  }

  private call(run: () => void): void {
    this.calling = true
    try {
      run()
    } finally {
      this.calling = false
    }
  }

  /** The finger is done: a player that was told nothing will answer nothing. */
  private settle(): void {
    if (!this.playerThere) this.finish('noPlayer')
    else if (this.gesture !== null && this.gesture.asked === null) this.finish('ignored')
    else this.update((gesture) => gesture)
  }

  private update(change: (gesture: TimelineGesture) => TimelineGesture): void {
    if (this.gesture === null) return
    this.gesture = change(this.gesture)
    const outcome = gestureEnding(this.gesture)
    if (outcome !== null) this.finish(outcome)
  }

  private finish(outcome: TimelineOutcome): void {
    const { gesture, subject } = this
    if (gesture === null || subject === null) return
    this.gesture = null
    const pageWatching = gesture.kind !== 'live' && gesture.asked !== null
    const pageDone = gesture.movingPageMs !== null || gesture.pageSays !== null
    if (pageWatching && !pageDone) subject.stopPage()
    this.deps.write({ ...timelineGestureLine(gesture, outcome, subject.context(), this.ice, this.deps.now()), warmPage: this.warmPage })
  }
}
