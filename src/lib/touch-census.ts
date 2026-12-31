/**
 * touch-census — probes for planning#1777 (a camera page that takes no touch while its picture goes on; cause not
 * proven). Plain counters, one line per camera page visit (when the app becomes inactive, or `CENSUS_AFTER_ACTIVE_MS`
 * after the visit starts, whichever comes first) and a second one only when the counts disagree. A visit starts at the
 * opening of a camera page and again at every return to `active`. Module state only: nothing renders from it, nothing
 * claims a touch, no line per touch, no timer while the app is away. The callers keep it off the web.
 */
import { log } from './logger.js'
import { openModalNames } from './open-modals.js'

export const CENSUS_AFTER_ACTIVE_MS = 20_000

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
  written: boolean
  timer: ReturnType<typeof setTimeout> | null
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
  written: true,
  timer: null,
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

export function noteTopScreen(pathname: string): void {
  census.screen = pathname
}

function stopTimer(): void {
  if (census.timer !== null) clearTimeout(census.timer)
  census.timer = null
}

function write(when: 'inactive' | '20s'): void {
  stopTimer()
  const page = census.pages.at(-1)
  if (page === undefined || census.written) return
  census.written = true
  const now = Date.now()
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
}

function startVisit(): void {
  stopTimer()
  census.counts = noCounts()
  census.lastTouchAtMs = null
  census.written = false
  if (census.away === null && census.pages.length > 0) census.timer = setTimeout(() => write('20s'), CENSUS_AFTER_ACTIVE_MS)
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
    return
  }
  if (next !== 'inactive' && next !== 'background') return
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
  startVisit()
  return () => {
    census.pages = census.pages.filter((page) => page.id !== id)
    if (census.pages.length === 0) stopTimer()
  }
}

/** For specs. */
export function resetTouchCensus(): void {
  stopTimer()
  census = fresh()
}
