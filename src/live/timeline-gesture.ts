/**
 * timeline-gesture — one gesture on a camera's timeline, from the finger to the picture (planning#1368).
 *
 * The sister of `live-open.ts`: it writes that line's context fields and joins the page's clock the same way. Pure and
 * immutable; `timeline-recorder.ts` feeds it and `embed/src/playback/timeline-gesture-watch.ts` is the page's half.
 *
 * ## The line: scope `live:timeline`, one per gesture
 *
 *  - `gesture`      `drag`, `tap` (a point, an event, a date) or `live` (back to live).
 *  - `origin`       which control: the ruler (`timeline`), the day strip (`heatmap`), an event card (`cluster`).
 *  - `clock`        where the times start. `move`: the first movement of the drag. `press`: the tap or the button.
 *                   `edge`: a scroll that reached the live end.
 *  - `releasedBy`   what ended the drag. `finger`: it left the glass (or the mouse button). `settle`: the list stopped
 *                   gliding after the finger had left. `idle`: the last movement of a wheel, which has no release.
 *  - `pictureMs`    `clock` to the first picture of the asked place on screen.
 *  - `movingMs`     the release to the first frame after the asked one, so the recording runs. From the press for a tap.
 *  - `liveMs`       `clock` to the first live picture.
 *  - `dragMs`       `clock` to the release.
 *  - `pictures`, `longestWaitMs`, `medianWaitMs`
 *                   how the picture followed the finger: how many were drawn before the release, and how long they took,
 *                   each counted from the first movement that no picture had answered yet. The longest includes the wait
 *                   still open at the release.
 *  - `drawnBy`      what said the frame was on screen (`GestureSignal`, or `DrawnSignal` for live). `state`: only the
 *                   player's `playing` state, from a page that cannot say more.
 *  - `joinSlackMs`  how much too long a time taken from the page can be (`page-clock.ts`).
 *  - `pageAnswered` the page took part. False for an older page: nothing it did could be measured.
 *  - `path`, `power`, `profileRequested`, `profileServed`, `iceLocal`, `iceRemote`, `iceProtocol`
 *                   as in `live:open`; `profileServed` is known for `live` only. The `ice` fields follow a reconnect
 *                   inside the same page, and are `null` until the new connection has said its path.
 *  - `totalMs`      `clock` to the end of the gesture, whatever the end was.
 *  - `warmPage`     the player was drawing in the app's ready page, as in `live:open`.
 *
 * A time nobody measured is `null`, never 0. `outcome` says how it ended (`TimelineOutcome`): `moving`, `held` and
 * `live` are what the viewer asked for, everything else is a gesture that did not get there.
 *
 * Not measured, so never in a line: the wall's own timeline (its tiles run the same session in another page, which no
 * gesture is named to), the floating player's strip, the progress bar of a clip, the ±1 frame and jump buttons
 * (`step` scope), and every seek the app makes by itself.
 *
 * One time can come out too short. The hub answers a resume or a change of speed with the same `loading` as a seek, and
 * does not say which it answers. When one was asked less than a round trip before the gesture's own seek, its answer is
 * taken for the seek's, and frames of the OLD place can count as `pictureMs` and `movingMs`. Not counted off like an
 * earlier seek, because the hub answers only a speed that differs from its own: an answer waited for in vain would lose
 * the line.
 *
 * ## Reading a median by path
 *
 * First how the frames were recognised, because a web view that stamps none says `next` and never `frame`:
 *
 *     sum by (meta_data_drawnBy) (count_over_time({job="…"} |= "live:timeline" | json
 *       | meta_data_gesture="drag" | meta_data_outcome="moving" | __error__="" [7d]))
 *
 * Then the median, for the signal that is there (`frame` below) and never over two of them together:
 *
 *     quantile_over_time(0.5, {job="…"} |= "live:timeline" | json
 *       | meta_data_gesture="drag" | meta_data_outcome="moving"
 *       | meta_data_drawnBy="frame" | meta_data_releasedBy="finger"
 *       | unwrap meta_data_movingMs | __error__="" [7d]) by (meta_data_path)
 *
 * That leaves out the flicks, which are most drags on a phone: they end when the list stops gliding, and `movingMs` counts
 * from there. They are the same query with their own release, read apart from the first:
 *
 *     quantile_over_time(0.5, {job="…"} |= "live:timeline" | json
 *       | meta_data_gesture="drag" | meta_data_outcome="moving"
 *       | meta_data_drawnBy="frame" | meta_data_releasedBy="settle"
 *       | unwrap meta_data_movingMs | __error__="" [7d]) by (meta_data_path)
 *
 * `job` is what the log destination was configured with. The same with `pictureMs` or `longestWaitMs`; for a tap
 * `gesture="tap"` without `releasedBy`; for live `gesture="live"`, `outcome="live"` and `liveMs`. `next` is the frame
 * after the hub's answer, which may still be one of the old place; `position` is that answer and no frame. A median over
 * successes hides the gestures that never got there, so read the count by `outcome` next to it.
 */
import type { ScrubSource } from '@dominevo/ui-library/playback'

import type { DrawnSignal, IcePath, LiveOpenReport, LiveProfile } from './live-open-report.js'
import type { CameraPower, LiveOpenContext, LiveOpenPath } from './live-open.js'
import { answered, heard, joinSlackMs, NO_PAGE_CLOCK, placed, CLOCK_GRAIN_MS, type PageClock } from './page-clock.js'
import type { FollowTally, GestureSignal, PageEnding, TimelineGestureReport } from './timeline-gesture-report.js'

export type TimelineGestureKind = 'drag' | 'tap' | 'live'
export type TimelineClock = 'move' | 'press' | 'edge'
export type ReleasedBy = 'finger' | 'settle' | 'idle'
/** What the player was told: show a still, play from there, or go back to live. */
export type PlayerAsk = 'still' | 'play' | 'live'

export type TimelineOutcome =
  /** The recording runs from the asked place. */
  | 'moving'
  /** The asked place is drawn and nothing was to move: the player is paused, or a range is being drawn. */
  | 'held'
  /** The live picture is back. */
  | 'live'
  /** Another gesture or another player command came first. */
  | 'superseded'
  /** The viewer went back to live before the picture. */
  | 'wentLive'
  /** The viewer left, or took another camera, before the picture. */
  | 'closed'
  /** The app went to the background. */
  | 'backgrounded'
  /** The picture was in, or went to, the system's small window: nobody saw it here. */
  | 'pip'
  /** Nothing was recorded there. */
  | 'gap'
  /** The player, its page or its connection failed. */
  | 'failed'
  /** There was no single player to ask: a camera held on its poster, a wall. What opens then is a `live:open`. */
  | 'noPlayer'
  /** The app asked the player for nothing: the live lock, or a repeat of the seek just made. */
  | 'ignored'

export interface TimelineGesture {
  readonly id: string
  readonly deviceId: number
  readonly kind: TimelineGestureKind
  readonly origin: ScrubSource | null
  readonly clock: TimelineClock
  readonly startMs: number
  readonly releasedMs: number | null
  readonly releasedBy: ReleasedBy | null
  /** The last thing the player was told, and when it was first told something. */
  readonly asked: PlayerAsk | null
  readonly askedMs: number | null
  readonly page: PageClock
  readonly pageAnswered: boolean
  /** Page times, placed on the app's clock only when the line is written: later reports join them better. */
  readonly picturePageMs: number | null
  readonly movingPageMs: number | null
  readonly livePageMs: number | null
  readonly drawnBy: GestureSignal | DrawnSignal | 'state' | null
  readonly follow: FollowTally | null
  readonly served: LiveProfile | null
  readonly pageSays: 'held' | PageEnding | null
}

export interface TimelineGestureLine {
  readonly deviceId: number
  readonly gesture: TimelineGestureKind
  readonly outcome: TimelineOutcome
  readonly origin: ScrubSource | null
  readonly clock: TimelineClock
  readonly releasedBy: ReleasedBy | null
  readonly pictureMs: number | null
  readonly movingMs: number | null
  readonly liveMs: number | null
  readonly dragMs: number | null
  readonly pictures: number | null
  readonly longestWaitMs: number | null
  readonly medianWaitMs: number | null
  readonly drawnBy: TimelineGesture['drawnBy']
  readonly joinSlackMs: number | null
  readonly pageAnswered: boolean
  readonly path: LiveOpenPath | null
  readonly profileRequested: LiveOpenContext['requested']
  readonly profileServed: LiveProfile | null
  readonly power: CameraPower | null
  readonly iceLocal: IcePath['local']
  readonly iceRemote: IcePath['remote']
  readonly iceProtocol: IcePath['protocol']
  readonly totalMs: number
}

export function beginTimelineGesture(input: {
  readonly id: string
  readonly deviceId: number
  readonly kind: TimelineGestureKind
  readonly origin: ScrubSource | null
  readonly clock: TimelineClock
  readonly atMs: number
}): TimelineGesture {
  const { atMs, ...what } = input
  return {
    ...what,
    startMs: atMs,
    releasedMs: null,
    releasedBy: null,
    asked: null,
    askedMs: null,
    page: NO_PAGE_CLOCK,
    pageAnswered: false,
    picturePageMs: null,
    movingPageMs: null,
    livePageMs: null,
    drawnBy: null,
    follow: null,
    served: null,
    pageSays: null,
  }
}

/** The player is being told something for this gesture at `nowMs`. */
export function gestureAsked(gesture: TimelineGesture, asked: PlayerAsk, nowMs: number): TimelineGesture {
  return { ...gesture, asked, askedMs: gesture.askedMs ?? nowMs }
}

export function gestureReleased(gesture: TimelineGesture, atMs: number, by: ReleasedBy): TimelineGesture {
  return { ...gesture, releasedMs: atMs, releasedBy: by }
}

/** Fold a page report in. One about another gesture or another camera changes nothing. */
export function gestureReported(gesture: TimelineGesture, report: TimelineGestureReport, nowMs: number): TimelineGesture {
  if (report.gesture !== gesture.id || report.deviceId !== gesture.deviceId) return gesture
  const { pageMs } = report
  const page = heard(gesture.page, nowMs, pageMs)
  const next: TimelineGesture = { ...gesture, page, pageAnswered: true }
  switch (report.step) {
    case 'taken':
      return { ...next, page: gesture.askedMs === null ? page : answered(page, gesture.askedMs, pageMs) }
    case 'picture':
      return gesture.picturePageMs !== null ? next : { ...next, picturePageMs: pageMs, drawnBy: report.signal }
    case 'released':
      return { ...next, follow: report.follow }
    case 'moving':
      return { ...next, movingPageMs: pageMs, drawnBy: report.signal }
    case 'held':
      return { ...next, pageSays: 'held' }
    case 'ended':
      return { ...next, pageSays: report.reason }
  }
}

/**
 * Back to live rebuilds the player, so its picture is told by the NEW page's `live:open` reports. A page that had
 * started before the press is the one being left; until one that started later says `ready`, nothing counts.
 */
export function livePageReported(gesture: TimelineGesture, report: LiveOpenReport, nowMs: number): TimelineGesture {
  if (gesture.kind !== 'live' || report.deviceId !== gesture.deviceId) return gesture
  if (report.step === 'ready') {
    if (nowMs - report.pageMs < gesture.startMs - CLOCK_GRAIN_MS) return gesture
    return { ...gesture, page: heard(NO_PAGE_CLOCK, nowMs, report.pageMs), pageAnswered: true }
  }
  if (!gesture.pageAnswered) return gesture
  const next: TimelineGesture = { ...gesture, page: heard(gesture.page, nowMs, report.pageMs) }
  if (report.step !== 'drawn') return next
  return { ...next, livePageMs: report.pageMs, drawnBy: report.signal, served: report.served }
}

/** The player of an older page, which reports nothing, said `playing` after it had started over. */
export function livePlayingWithoutReport(gesture: TimelineGesture): TimelineGesture {
  return gesture.kind !== 'live' || gesture.pageAnswered ? gesture : { ...gesture, drawnBy: 'state' }
}

/** How the gesture ended, or `null` while there is still something to wait for. */
export function gestureEnding(gesture: TimelineGesture): TimelineOutcome | null {
  if (gesture.kind === 'live') return gesture.drawnBy === null ? null : 'live'
  if (gesture.movingPageMs !== null) return 'moving'
  if (gesture.pageSays !== null) return gesture.pageSays
  const letGo = gesture.kind === 'tap' || gesture.releasedMs !== null
  return letGo && gesture.asked === 'still' && gesture.picturePageMs !== null ? 'held' : null
}

/** From `fromMs` to a page time; `null` when either is unknown, or when the page time falls before it. */
function since(gesture: TimelineGesture, fromMs: number | null, pageMs: number | null): number | null {
  if (fromMs === null || pageMs === null) return null
  const atMs = placed(gesture.page, pageMs)
  if (atMs === null || atMs - fromMs < -CLOCK_GRAIN_MS) return null
  return Math.max(0, Math.round(atMs - fromMs))
}

/** The line of a gesture that ended as `outcome` at `nowMs`. */
export function timelineGestureLine(
  gesture: TimelineGesture,
  outcome: TimelineOutcome,
  context: LiveOpenContext,
  ice: IcePath,
  nowMs: number,
): TimelineGestureLine {
  const { startMs, releasedMs, follow } = gesture
  const lastPageMs = outcome === 'moving' ? gesture.movingPageMs : outcome === 'live' ? gesture.livePageMs : null
  return {
    deviceId: gesture.deviceId,
    gesture: gesture.kind,
    outcome,
    origin: gesture.origin,
    clock: gesture.clock,
    releasedBy: gesture.releasedBy,
    pictureMs: since(gesture, startMs, gesture.picturePageMs),
    movingMs: since(gesture, gesture.kind === 'drag' ? releasedMs : startMs, gesture.movingPageMs),
    liveMs: since(gesture, startMs, gesture.livePageMs),
    dragMs: releasedMs === null ? null : releasedMs - startMs,
    pictures: follow?.pictures ?? null,
    longestWaitMs: follow?.longestWaitMs ?? null,
    medianWaitMs: follow?.medianWaitMs ?? null,
    drawnBy: gesture.drawnBy,
    joinSlackMs: joinSlackMs(gesture.page),
    pageAnswered: gesture.pageAnswered,
    path: context.path,
    profileRequested: context.requested,
    profileServed: gesture.served,
    power: context.power,
    iceLocal: ice.local,
    iceRemote: ice.remote,
    iceProtocol: ice.protocol,
    totalMs: since(gesture, startMs, lastPageMs) ?? Math.max(0, Math.round(nowMs - startMs)),
  }
}
