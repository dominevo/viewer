/**
 * touch-census — probes for planning#1777 (a camera page that takes no touch while its picture goes on; cause not
 * proven). Plain counters. A span starts at the opening of a camera page and again at every return to `active`, with
 * fresh counts. Lines, at most `CENSUS_MAX_LINES` for one opening of a camera page:
 *  - one `CENSUS_AFTER_ACTIVE_MS` into the first span that lasts that long;
 *  - at a departure (the app becoming inactive): the first one of the page, the first one after the line above, and any
 *    later one that follows `CENSUS_AFTER_ACTIVE_MS` without a touch (a page that died says so when it is closed by
 *    hand); the last kind leaves room for the two before it.
 * A second line goes with one only when its counts disagree. Module state only: nothing renders from it, nothing claims
 * a touch, no line per touch, no timer while the app is away. The callers keep it off the web.
 *
 * On iPhone the windows are read too (`window-probe.ts`): `WINDOWS_AFTER_RETURN_MS` after each return on a camera page,
 * and with each census line. They are logged (`live:pip` `windows`) only when a window that is not the app's would take
 * the touch, or when a census line counted none; at most `CENSUS_MAX_LINES` for one opening of a camera page.
 */
import { log } from './logger.js'
import { openModalNames } from './open-modals.js'
import { describeWindows, foreignTakers } from './window-probe.js'

export const CENSUS_AFTER_ACTIVE_MS = 20_000
export const CENSUS_MAX_LINES = 5
export const WINDOWS_AFTER_RETURN_MS = 1_500

type Disagreement = 'no-responder-call' | 'gesture-without-raw-touch'

interface Counts {
  /** Touch starts seen by the app root, before any responder negotiation. */
  raw: number
  /** The root's responder-capture calls. */
  responder: number
  /** `onBegin` of the camera page's gestures. */
  gesture: number
  /** Touches the player's frame was asked about. */
  player: number
}

interface Away {
  readonly how: 'inactive' | 'background'
  readonly sinceMs: number
}

interface Census {
  counts: Counts
  lastTouchAtMs: number | null
  activeAtMs: number | null
  away: Away | null
  left: { readonly how: Away['how']; readonly forMs: number } | null
  /** Camera pages mounted, the newest last. */
  pages: readonly { readonly id: number; readonly deviceId: number }[]
  /** When the running span began. */
  spanAtMs: number
  lines: number
  lastLineAtMs: number | null
  /** The line of a span that lasted has been written for this page. */
  timedLineWritten: boolean
  /** That line is waiting for the departure that follows it. */
  departureDue: boolean
  timer: ReturnType<typeof setTimeout> | null
  windowsTimer: ReturnType<typeof setTimeout> | null
  windowLines: number
  screen: string | null
}

const noCounts = (): Counts => ({ raw: 0, responder: 0, gesture: 0, player: 0 })

const fresh = (): Census => ({
  counts: noCounts(),
  lastTouchAtMs: null,
  activeAtMs: null,
  away: null,
  left: null,
  pages: [],
  spanAtMs: 0,
  lines: 0,
  lastLineAtMs: null,
  timedLineWritten: false,
  departureDue: false,
  timer: null,
  windowsTimer: null,
  windowLines: 0,
  screen: null,
})

let census = fresh()
let nextPageId = 0

export function noteRawTouch(): void {
  census.counts.raw += 1
  census.lastTouchAtMs = Date.now()
}

export function noteResponderTouch(): void {
  census.counts.responder += 1
}

export function noteGestureBegin(): void {
  census.counts.gesture += 1
}

export function notePlayerTouch(): void {
  census.counts.player += 1
}

export function noteTopScreen(pattern: string): void {
  census.screen = pattern
}

function stopTimer(): void {
  if (census.timer !== null) clearTimeout(census.timer)
  census.timer = null
}

function stopWindowsTimer(): void {
  if (census.windowsTimer !== null) clearTimeout(census.windowsTimer)
  census.windowsTimer = null
}

/** Reads the windows; says them when one that is not the app's takes the touch, or no touch was counted. */
function readWindows(deviceId: number, isWithoutTouch: boolean): void {
  void describeWindows().then((windows) => {
    if (windows === null || census.windowLines >= CENSUS_MAX_LINES) return
    const takers = foreignTakers(windows)
    if (takers.length === 0 && !isWithoutTouch) return
    census.windowLines += 1
    log.info('live:pip', 'windows', {
      tags: { deviceId },
      foreignTakers: takers.map((window) => window.className),
      isWithoutTouch,
      windows,
    })
  })
}

/** Whether this departure is worth one of the page's lines. */
function departureSpeaks(now: number): boolean {
  if (census.lines === 0 || census.departureDue) return true
  const quietSince = Math.max(census.spanAtMs, census.lastLineAtMs ?? 0, census.lastTouchAtMs ?? 0)
  // Two lines are kept for the lasting span and the departure after it.
  const room = census.timedLineWritten ? CENSUS_MAX_LINES : CENSUS_MAX_LINES - 2
  return now - quietSince >= CENSUS_AFTER_ACTIVE_MS && census.lines < room
}

function write(when: 'inactive' | '20s'): void {
  stopTimer()
  const page = census.pages.at(-1)
  if (page === undefined || census.lines >= CENSUS_MAX_LINES) return
  if (when === 'inactive' && !departureSpeaks(Date.now())) return
  const now = Date.now()
  census.lines += 1
  census.lastLineAtMs = now
  census.departureDue = when === '20s'
  if (when === '20s') census.timedLineWritten = true
  const { counts, left } = census
  const tags = { deviceId: page.deviceId }
  log.info('live:pip', 'touch census', {
    tags,
    when,
    rawTouches: counts.raw,
    responderCalls: counts.responder,
    gestureBegins: counts.gesture,
    playerTouches: counts.player,
    sinceActiveS: census.activeAtMs === null ? null : Math.round((now - census.activeAtMs) / 1000),
    lastTouchBeforeMs: census.lastTouchAtMs === null ? null : now - census.lastTouchAtMs,
    leftBefore: left?.how ?? 'never',
    leftForMs: left?.forMs ?? null,
    modals: openModalNames(),
    screen: census.screen,
  })
  const kinds: Disagreement[] = [
    ...(counts.raw > 0 && counts.responder === 0 ? (['no-responder-call'] as const) : []),
    ...(counts.gesture > 0 && counts.raw === 0 ? (['gesture-without-raw-touch'] as const) : []),
  ]
  if (kinds.length > 0) log.info('live:pip', 'touch census disagreement', { tags, kinds })
  readWindows(page.deviceId, counts.raw === 0)
}

function startVisit(): void {
  stopTimer()
  census.counts = noCounts()
  census.lastTouchAtMs = null
  census.spanAtMs = Date.now()
  // A departure is owed to the span that said it lasted, not to a later one.
  census.departureDue = false
  if (census.away === null && census.pages.length > 0 && !census.timedLineWritten) {
    census.timer = setTimeout(() => write('20s'), CENSUS_AFTER_ACTIVE_MS)
  }
}

/** The app's state, as `AppState` says it. */
export function appStateChanged(next: string): void {
  const now = Date.now()
  if (next === 'active') {
    const { away } = census
    if (away === null && census.activeAtMs !== null) return
    census.left = away === null ? null : { how: away.how, forMs: now - away.sinceMs }
    census.away = null
    census.activeAtMs = now
    startVisit()
    const page = census.pages.at(-1)
    if (away !== null && page !== undefined) {
      stopWindowsTimer()
      census.windowsTimer = setTimeout(() => readWindows(page.deviceId, false), WINDOWS_AFTER_RETURN_MS)
    }
    return
  }
  if (next !== 'inactive' && next !== 'background') return
  stopWindowsTimer()
  if (census.away === null) {
    write('inactive')
    census.away = { how: next, sinceMs: now }
  } else if (next === 'background') {
    census.away = { ...census.away, how: 'background' }
  }
}

/** A camera page is on screen; the returned function says it left. */
export function openCameraVisit(deviceId: number): () => void {
  nextPageId += 1
  const id = nextPageId
  census.pages = [...census.pages, { id, deviceId }]
  census.lines = 0
  census.lastLineAtMs = null
  census.timedLineWritten = false
  census.windowLines = 0
  startVisit()
  return () => {
    census.pages = census.pages.filter((page) => page.id !== id)
    if (census.pages.length === 0) {
      stopTimer()
      stopWindowsTimer()
    }
  }
}

/** For specs. */
export function resetTouchCensus(): void {
  stopTimer()
  stopWindowsTimer()
  census = fresh()
}
