/**
 * live-open — one opening of a live player, from the press to the first drawn picture (planning#1652).
 *
 * Pure and immutable: a host feeds it what happened and when, and gets back ONE line when the opening ends. The React
 * half is `use-live-open.ts`.
 *
 * ## The two clocks
 *
 * The page reports durations since its own navigation (`pageMs`), the host reads its own clock when a report arrives.
 * `page-clock.ts` joins the two, so a report held up by a busy app thread is placed where it happened, not where it was
 * read. A new document restarts `pageMs`, so its `ready`, the first thing
 * it says, drops the estimate and everything the previous one measured.
 *
 * ## What the numbers mean
 *
 * Every `…Ms` counts from the start (`clock`), and one nobody measured is `null`, never 0.
 *
 * `drawnMs` is the page's word: the picture is drawn there. The player's cover may still be over it, on the ready page
 * until the camera page is at rest, so `shownMs` is the later of the two: drawn, and the cover starting to lift. It is
 * `null` when the opening ended with the cover still there.
 *
 * ## The ready page against a page of its own
 *
 *     quantile_over_time(0.5, {job="…"} |= "live:open" | json
 *       | meta_data_outcome="playing" | meta_data_clock="tap" | __error__=""
 *       | unwrap meta_data_shownMs | __error__="" [7d]) by (meta_data_path, meta_data_warmPage)
 *
 * `meta_data_drawnMs` instead compares with lines older than `shownMs`; it flatters the ready page.
 *
 * ## The media connection against WebRTC
 *
 * The same query `by (meta_data_transport, meta_data_codec, meta_data_warmConnection)`. The transport is the person's
 * choice and never changes within an opening. `lastFailure` is what went wrong, with `failures` the attempts lost before
 * the picture. Both are timed at the same instants: the press, and the first picture the page's video presents.
 * `waitedFor="waking"` is a battery camera that slept. `profileRequested` is `automatic-fixed` where "Automatic" climbs
 * once, by the page (`embed:transport` has a line for it), and `auto` where the hub's ladder does it.
 *
 * A tile of a wall on the media connection writes the same line with `place="wall"` (`src/grid-embed/wall-openings.ts`);
 * the line of a single view has no `place`. A tile on WebRTC alone writes none.
 *
 * An opening the ready page lost on the way (`live:ready` warns) counts as `warmPage` false, with the time it cost.
 */
import {
  NOTHING_KNOWN,
  type DrawnHow,
  type DrawnSignal,
  type IcePath,
  type LiveFailure,
  type LiveOpenReport,
  type LiveProfile,
  type LiveTransportKind,
} from './live-open-report.js'
import type { LiveOpenIntent, LiveOpenOrigin } from './live-open-intent.js'
import { closerPageStart } from './page-clock.js'

/** What the times start from: the press, the app receiving a link or a notification, or (no press known) the mount. */
export type LiveOpenClock = 'tap' | 'received' | 'mount'

export type LiveOpenOutcome =
  /** The picture came. */
  | 'playing'
  /** The viewer left before the picture. */
  | 'closed'
  /** The viewer left before the picture, after the player had reported at least one error. */
  | 'failed'
  /** The app went to the background before the picture: what follows is suspended time, not an opening. */
  | 'backgrounded'

export type LiveOpenPath = 'home' | 'away' | 'mesh'
/** Whether the surface can tell a loaded page from an error page. */
export type PageLoad = 'sure' | 'unsure'
export type CameraPower = 'mains' | 'battery'

export interface LiveOpening {
  readonly deviceId: number
  readonly origin: LiveOpenOrigin | 'unknown'
  readonly clock: LiveOpenClock
  readonly startMs: number
  readonly view: 'live' | 'recorded'
  readonly hostMountedMs: number | null
  readonly pageLoadedMs: number | null
  /** `sure`: the surface knows a page loaded. `unsure`: it says the same for an error page. */
  readonly pageLoad: PageLoad | 'failed' | null
  /** The page was there before the press: the app's ready live view (`ready-view/`). */
  readonly warmPage: boolean
  readonly connectedMs: number | null
  readonly drawnMs: number | null
  /** What said the picture was there. `state`: only the player's `playing` state, from a page that cannot say more. */
  readonly drawnBy: DrawnSignal | 'state' | null
  readonly ice: IcePath
  readonly served: LiveProfile | null
  /** What carries the picture. WebRTC unless the page says otherwise. */
  readonly transport: LiveTransportKind
  /** Attempts on the media connection that came to nothing. The page makes the next one itself. */
  readonly failures: number
  readonly lastFailure: LiveFailure | null
  readonly how: DrawnHow
  readonly retries: number
  readonly failed: boolean
  /** The page said it reports the drawn picture. */
  readonly pageReports: boolean
  /** The page was rebuilt and the new document has not said `ready`: what still arrives is the old one's. */
  readonly awaitingReady: boolean
  /** The page's start on this clock, as close as the reports so far allow. */
  readonly pageStartMs: number | null
}

/** What the app already knows about the open, read when the line is written. */
export interface LiveOpenContext {
  readonly path: LiveOpenPath | null
  readonly requested: LiveProfile | 'auto' | null
  readonly power: CameraPower | null
}

/** The line. The device id is its only identity: no name, no address, no URL. */
export interface LiveOpenLine extends DrawnHow {
  readonly deviceId: number
  readonly outcome: LiveOpenOutcome
  readonly origin: LiveOpenOrigin | 'unknown'
  readonly clock: LiveOpenClock
  readonly view: 'live' | 'recorded'
  readonly hostMountedMs: number | null
  readonly pageLoadedMs: number | null
  /** Opened on the app's ready page. Then `pageLoadedMs` is when that page took the camera. */
  readonly warmPage: boolean
  readonly connectedMs: number | null
  readonly drawnMs: number | null
  /** The viewer sees the picture. */
  readonly shownMs: number | null
  /** To the picture, or to the moment the opening ended without one. */
  readonly totalMs: number
  readonly drawnBy: LiveOpening['drawnBy']
  readonly path: LiveOpenPath | null
  readonly iceLocal: IcePath['local']
  readonly iceRemote: IcePath['remote']
  readonly iceProtocol: IcePath['protocol']
  readonly profileRequested: LiveOpenContext['requested'] | 'automatic-fixed'
  readonly profileServed: LiveProfile | null
  readonly power: CameraPower | null
  readonly retries: number
  readonly transport: LiveTransportKind
  readonly failures: number
  readonly lastFailure: LiveFailure | null
}

export const NO_ICE: IcePath = { local: null, remote: null, protocol: null }

/** What one page session reported; gone when another says `ready`. */
const NO_REPORT = {
  connectedMs: null,
  ice: NO_ICE,
  served: null,
  transport: 'webrtc',
  failures: 0,
  lastFailure: null,
  how: NOTHING_KNOWN,
  pageStartMs: null,
} as const

/** What one document measured; gone when another document takes its place. */
const NO_DOCUMENT = {
  ...NO_REPORT,
  pageLoadedMs: null,
  pageLoad: null,
  warmPage: false,
  pageReports: false,
} as const

function clockOf(intent: LiveOpenIntent | null): LiveOpenClock {
  if (intent === null) return 'mount'
  return intent.origin === 'link' || intent.origin === 'notification' ? 'received' : 'tap'
}

/** The player took the camera at `nowMs`: a fresh mount, or a switch inside a mounted player. */
export function beginLiveOpen(input: {
  readonly deviceId: number
  readonly intent: LiveOpenIntent | null
  readonly view: LiveOpening['view']
  readonly nowMs: number
}): LiveOpening {
  const { deviceId, intent, view, nowMs } = input
  return {
    deviceId,
    origin: intent?.origin ?? 'unknown',
    clock: clockOf(intent),
    startMs: intent?.atMs ?? nowMs,
    view,
    hostMountedMs: intent === null ? null : nowMs - intent.atMs,
    drawnMs: null,
    drawnBy: null,
    retries: 0,
    failed: false,
    awaitingReady: false,
    ...NO_DOCUMENT,
  }
}

/** A new document started loading: what the previous one measured says nothing about this one. */
export function pageStarted(opening: LiveOpening): LiveOpening {
  return { ...opening, ...NO_DOCUMENT }
}

/** The surface finished loading. It says so after a failure too, which is not a page. */
export function pageLoaded(opening: LiveOpening, nowMs: number, pageLoad: PageLoad): LiveOpening {
  if (opening.pageLoad === 'failed') return opening
  return { ...opening, pageLoadedMs: nowMs - opening.startMs, pageLoad }
}

/** A page loaded earlier took the camera. */
export function pageWasReady(opening: LiveOpening, nowMs: number): LiveOpening {
  return { ...pageLoaded(pageStarted(opening), nowMs, 'sure'), warmPage: true }
}

export function pageLoadFailed(opening: LiveOpening): LiveOpening {
  return { ...opening, pageLoadedMs: null, pageLoad: 'failed' }
}

/** The host rebuilt the page. Still the same opening: the viewer is still waiting for the same picture. */
export function pageRetried(opening: LiveOpening): LiveOpening {
  return { ...pageStarted(opening), awaitingReady: true, retries: opening.retries + 1 }
}

export function openFailed(opening: LiveOpening): LiveOpening {
  return { ...opening, failed: true }
}

/** Fold a page report in. One about another camera (a late message across a switch) changes nothing. */
export function pageReported(opening: LiveOpening, report: LiveOpenReport, nowMs: number): LiveOpening {
  if (report.deviceId !== opening.deviceId) return opening
  if (report.step === 'ready') {
    return { ...opening, ...NO_REPORT, pageReports: true, awaitingReady: false, pageStartMs: nowMs - report.pageMs }
  }
  if (opening.awaitingReady) return opening
  const pageStartMs = closerPageStart(opening.pageStartMs, nowMs, report.pageMs)
  const next: LiveOpening = { ...opening, pageReports: true, pageStartMs }
  const atMs = Math.max(0, Math.round(pageStartMs + report.pageMs - opening.startMs))
  switch (report.step) {
    case 'connected':
      return { ...next, connectedMs: atMs }
    case 'path':
      return { ...next, ice: report.ice }
    case 'transport':
      return { ...next, transport: report.transport }
    case 'trouble':
      return { ...next, failures: next.failures + 1, lastFailure: report.failure }
    case 'drawn':
      return {
        ...next,
        drawnMs: atMs,
        drawnBy: report.signal,
        served: report.served,
        how: report.how ?? NOTHING_KNOWN,
      }
  }
}

/** The app drew the first picture itself (planning#1794): over the hub's protocol, whether the page is there or not. */
export function hostDrawn(opening: LiveOpening, served: LiveProfile | null, nowMs: number): LiveOpening {
  return { ...opening, transport: 'media', served, drawnMs: nowMs - opening.startMs, drawnBy: 'playing' }
}

/** The player said `playing`. Proof of a picture only from a page that has no better one to give. */
export function playingWithoutReport(opening: LiveOpening): LiveOpening {
  return opening.pageReports ? opening : { ...opening, drawnBy: 'state' }
}

/** The opening is over because the picture is there. */
export function hasPicture(opening: LiveOpening): boolean {
  return opening.drawnBy !== null
}

/** When the viewer saw the picture: `line` was made as it was drawn, `uncoveredAtMs` is when the cover went. */
export function shownAt(line: LiveOpenLine, startMs: number, uncoveredAtMs: number): LiveOpenLine {
  return { ...line, shownMs: Math.max(line.totalMs, uncoveredAtMs - startMs) }
}

/** The line of an opening that ends at `nowMs`; `ending` is why, when it ends without a picture. */
export function liveOpenLine(
  opening: LiveOpening,
  ending: 'closed' | 'backgrounded',
  context: LiveOpenContext,
  nowMs: number,
): LiveOpenLine {
  const gaveUp: LiveOpenOutcome = ending === 'closed' && opening.failed ? 'failed' : ending
  return {
    deviceId: opening.deviceId,
    outcome: hasPicture(opening) ? 'playing' : gaveUp,
    origin: opening.origin,
    clock: opening.clock,
    view: opening.view,
    hostMountedMs: opening.hostMountedMs,
    pageLoadedMs: opening.pageLoad === 'sure' || opening.pageReports || hasPicture(opening) ? opening.pageLoadedMs : null,
    warmPage: opening.warmPage,
    connectedMs: opening.connectedMs,
    drawnMs: opening.drawnMs,
    shownMs: null,
    totalMs: opening.drawnMs ?? nowMs - opening.startMs,
    drawnBy: opening.drawnBy,
    path: context.path,
    iceLocal: opening.ice.local,
    iceRemote: opening.ice.remote,
    iceProtocol: opening.ice.protocol,
    profileRequested:
      opening.transport === 'media' && context.requested === 'auto' ? 'automatic-fixed' : context.requested,
    profileServed: opening.served,
    power: context.power,
    retries: opening.retries,
    transport: opening.transport,
    failures: opening.failures,
    lastFailure: opening.lastFailure,
    ...opening.how,
  }
}
