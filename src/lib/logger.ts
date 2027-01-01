/**
 * Unified app logger (srcV2).
 *
 * One entry point — `log.debug/info/warn/error(scope, msg, data?)` — callable
 * from anywhere (React or not). Entries land in an in-memory ring buffer (the
 * Settings → Logs page reads it) and are batched-shipped to the connected server
 * (`/addon/stream-broker/clientlog`) so they can be debugged from the hub.
 *
 * Verbosity: `debug`-level entries are dropped unless DEBUG MODE is on
 * (`setLogVerbose(true)`, driven by `device-settings.debugMode`). `info`/`warn`/
 * `error` are always kept. Shipping: `warn`/`error` always, everything in debug
 * mode, plus `info` from the diagnostic scopes in `ALWAYS_SHIP_SCOPES` — see
 * the note there for what shipping nothing at `info` had been hiding.
 *
 * Shipping honours the ingest's answer (`log-ship-policy.ts`): a refused batch
 * is requeued behind a backoff, an oversized one is retried smaller, a malformed
 * one is dropped — and every dropped line is counted (`getLogShipStats`).
 *
 * File sink: on iOS / Android every kept entry also goes to a rotated file
 * (`log-file-sink.ts`, registered through `setLogSink`), so a session that never
 * reached a hub can still be shared from Settings → Logs.
 *
 * Embed bridge: the recording/grid WebView embeds emit `{type:'log'}` messages;
 * the native hosts forward them here as `log.debug('embed:…', …)`, so scrub/frame
 * diagnostics flow into the same buffer + server pipeline.
 */
import { create } from 'zustand'
import {
  classifyShipStatus,
  shipBackoffMs,
  takeShipBatch,
  utf8Length,
  SHIP_BODY_MAX_BYTES,
  type ShipVerdict,
} from './log-ship-policy.js'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface LogEntry {
  readonly id: number
  /** ms epoch */
  readonly ts: number
  readonly level: LogLevel
  readonly scope: string
  readonly msg: string
  readonly data?: unknown
}

const MAX_ENTRIES = 2000
const SHIP_INTERVAL_MS = 4000
const SHIP_MAX_BATCH = 200
const SHIP_REQUEUE_CAP = 400
/**
 * Serialised entries per request, in characters. The hub refuses a body over
 * 512 KiB; a character is at most three UTF-8 bytes, so this stays under it
 * whatever the text is.
 */
const SHIP_MAX_BATCH_CHARS = 128 * 1024
/** At most one "this many lines were dropped" line per this long. */
const SHIP_STATS_REPORT_MS = 60_000
/** Scope of the shipper's own lines (what it dropped, and why). */
export const SHIP_SCOPE = 'log-ship'
/** Scope of the on-device file sink's own lines (`log-file-native.ts`). */
export const LOG_FILE_SCOPE = 'log-file'

/**
 * Scopes that are NEVER queued for the hub — whatever the level, debug mode
 * included. They are the pipeline talking about itself: a line saying "the hub
 * refused these lines" must not be the next line it refuses (a hub answering
 * 400 to everything would otherwise be fed one more batch a minute, for ever),
 * and a line about this device's log file means nothing to a hub. They stay in
 * the ring buffer and the file, which is where they are read.
 */
const NEVER_SHIP_SCOPES: ReadonlySet<string> = new Set([SHIP_SCOPE, LOG_FILE_SCOPE])

/**
 * Scopes whose `info` lines ALWAYS ship, debug mode or not.
 *
 * ## What this fixes
 *
 * `emit` only queued a line for the hub when `verbose || warn || error`. Every
 * diagnostic scope this app has writes at `info` — so in normal operation NONE
 * of them left the device. `lifecycle-trace.ts` states in its own docblock
 * "These lines ship to the hub through the normal log pipeline, so a session on
 * a phone is readable from Loki afterwards"; that was not true, and the
 * cold-start timings in `LiveViewWebView` were equally invisible. The design
 * was written down and never wired, which reads as verification and is worse
 * than having no instrumentation at all.
 *
 * ## Why an allowlist rather than shipping all `info`
 *
 * `info` is also the level for ordinary chatter, and this pipe is a POST every
 * 4 s to a hub already measured at 70-95% main thread. These scopes are
 * low-rate and bounded — a handful of lines per launch and per connection
 * transition — and they are the only ones a latency question can be answered
 * from. Anything noisier belongs at `debug`, behind the debug-mode switch.
 */
const ALWAYS_SHIP_SCOPES: ReadonlySet<string> = new Set([
  // One line per opening of the app's own live picture (planning#1794).
  'live:picture',
  // What came of the sound a person asked for (planning#1368): one line per unmute, from the page and from the app.
  'embed:sound',
  'live:sound',
  // Native notification code (extensions, delegate) has no JS of its own; its redacted lines are fed here.
  'push-kit',
  'boot',
  // What opening each hub app cost: size, read, evaluation, first render (planning#909). One line per app load.
  'apps:load',
  'cold-query',
  'conn',
  'conn:lifecycle',
  // Session renewals and sign-outs: the only trace of why a viewer was signed out.
  'session',
  // How the PREVIOUS runtime ended. `error` ships anyway; this entry is for the
  // one `info` line each launch writes, which is the line that says a crash
  // happened at all. The 2026-08-20 report arrived with debug mode OFF, so a
  // launch verdict gated on verbose would not have existed. See
  // `lib/crash-record.ts`.
  'crash',
  // Which voice read a text aloud and why that one, or why nothing was spoken (planning#1466): one line per
  // `speak`, plus the installed voices of a language when that list changes. The report it answers ("the app
  // speaks with another voice than the system") is filed with debug mode off. See `plugins/kit-speech-log.ts`.
  'speech',
  // The shell's assistant (planning#1520): one line per run (verb, engine, outcome, duration, lengths), per consent
  // answer and per start, stop or person change of its owner. "The assistant said it is not available" is filed
  // with debug mode off. Never a prompt, an answer or a translated text: see `plugins/kit-ai-log.ts`.
  'ai',
  // The watch diagnostics probe (planning#1242): the operator runs it once on a real watch and reads the answer
  // from the hub, debug mode or not. A few lines per run (one per probe result), nothing continuous.
  'watch:probe',
  // The resume/reconnect reconcile decisions. Its own module states "every
  // outcome is logged, including the ones that do nothing" — and none of them
  // left the device, so the SECOND report of the same stale-camera-list symptom
  // (2026-08-19) arrived with no trail at all and had to be re-derived from the
  // code. A handful of lines per resume; low-rate and bounded, like the rest.
  'data:reconcile',
  // What the CLIP surface did, as three cumulative lines (`clip-telemetry.ts`):
  // one per burst of list asks, of stills and of playback resolutions, each
  // carrying the burst and the totals since launch. Always on, because the
  // report that needed them arrived with the surface silent — the scope spoke
  // on failure only, so "it ran and produced nothing" and "it never ran" were
  // the same absence of lines (2026-09-21). Bounded by construction: a burst
  // of 300 stills is still one line.
  'clips',
  'events:feed',
  'events:media',
  // One line per live opening, picture or not: from the press to the first drawn frame, phase by phase, and why it
  // ended. See `live/live-open.ts`.
  'live:open',
  // One line per gesture on a camera's timeline: from the finger to the picture, how the picture followed it, and back
  // to live, or why it did not get there. The fields and the query are in `live/timeline-gesture.ts`.
  'live:timeline',
  // Both halves of the system-PiP handoff: the page's answer to a request, and
  // every LATER presentation-mode change. The swipe-back handoff navigates on
  // that answer and unmounts the player, so a "the PiP window died" report is
  // unreadable without them — and the 2026-09-01 report arrived with debug
  // mode off, exactly like the crash and reconcile gaps above. A handful of
  // lines per gesture.
  'live:pip',
  // The player's teardown. Its whole purpose is to be readable NEXT TO
  // `live:pip`: system PiP is anchored to the WKWebView this line reports the
  // release of, so "did the unmount kill the window" is answered by the two
  // timestamps and by nothing else. One line per player.
  // The host→embed mute handoff (planning#937): one line per open.
  'live:mute',
  'live:lifecycle',
  'live:warmup',
  'media:snapshot',
  // Finger down → first scrub frame painted, one line per drag. The hub's drag
  // census stops at "on the wire" (`firstPushMs`); this is the only record of
  // the decode+paint leg, and a diagnostic gated on debug mode would not exist
  // in any report the operator actually files.
  'scrub:first-frame',
  // Recorded playback E2E: 5 s getStats census + land/play intent. Without
  // this allowlist the probe existed only behind debug mode, so a "playback
  // takes seconds / hiccups" report arrived with no client trail.
  // Every outcome of a `playClip` the host injected: arrived, sent to the
  // broker, or refused with the reason. Always on, because a clip that does
  // not play was reported with nothing at all between the tap and the silence
  // — and the app cannot even tell whether the command reached the embed it is
  // running, which may be the hub's copy rather than its own (2026-09-21).
  // A handful of lines per tap.
  'embed:clip:play',
  'embed:playback',
  // The client's half of the adaptive-tier join: the viewport and pixel ratio
  // this app measured, the downlink it managed to measure (and the origin it
  // probed — null means the probe had nowhere to go, which is how the native
  // WebView spent every session pinned to the sub-stream), and the live
  // profile it landed on. The hub logs its own pick from those same inputs, so
  // without this line a "quality always drops to low" report shows the hub
  // scoring hints and never shows whether the app sent any. One line per
  // decision CHANGE — not per offer, not per tick. See `live/embed-log-level.ts`,
  // which owns the other half of this pairing (the level the bridge forwards at).
  'embed:adaptive',
  // The receiver's distress / served-profile-change lines of an `auto` session (rate-limited).
  'embed:receiver',
  'embed:transport',
  'embed:talk',
  // A highlight trigger rising and what became of its vibration / tone, rate-limited
  // in the page; the host's own `live:highlight` lines are listed below.
  'embed:highlight',
  // A grid tile rebuilt its connection, with the reason (stall vs the player's own reconnect).
  'embed:grid-tile',
  // One ±10 s / one-frame press end to end (`lib/step-trace.ts`, the embed's
  // `step-watch.ts`): the press, the jog base, the commands that follow it and
  // the frame the player shows. Bounded per press, silent while playing.
  'playback:step',
  'embed:step',
  'live:highlight',
  // Cold-start phase breakdown, once per connect. `LiveViewWebView` has always
  // forwarded this at `info` and it has never been listed here, so it has never
  // shipped — the exact half-wired shape this allowlist exists to prevent, and
  // the reason `onConnectTiming`'s own docblock ("lets an embedding host ship
  // the numbers to its own logs instead of them dying in the in-WebView
  // console") was not true. One line per connect.
  'embed:webrtc-timing',
  // One line per timeline drag (the commit census: mapping mode counts,
  // velocities, span). Without this entry the line ships only in verbose and
  // the hub's per-drag `mapFine`/`mapCoarse` have no client counterpart —
  // exactly the "an info scope not in the allowlist is invisible" trap the
  // 2026-08-07 instrumentation spec warns about. One line per gesture,
  // low-rate and bounded like the rest.
  // Data-change deduped (`cluster-render-state-signature`): a handful per screen per hour.
  'theater:clusters',
  'theater:scrub',
  // The camera-detail layout decision — one line per TRANSITION (rotation,
  // Split View drag, rail appearing, measurement accepted/expired), carrying
  // the raw window, the device screen, both thresholds and the column width.
  // "In landscape la timeline va sotto" has been reported three times and
  // re-diagnosed twice from the code alone, because the geometry line next to
  // it is `debug` and the operator files with debug mode off — so the four
  // numbers that actually pick `stack` vs `wide` have never left a device. Same
  // bound as the entries above: quantised by physics, silent while the tablet
  // sits still. See `screens/camera-detail/layout-trace.ts`.
  'theater:layout',
  // The playback machine's own `commitScrub` line — the app-side half of the
  // dragId join (`ui-library/playback/scrub-drag-id` / C1 in the 2026-08-26 scrub-debug plan).
  // The hub's `scrub-feeder:*`/`recorded:seek-*` lines carry the hub's clock;
  // this carries the phone's; a debug-gated line would leave no trail in any
  // report filed with debug mode off — the exact gap C1 exists to close. One
  // line per gesture commit, not per tick.
  'playback:machine',
  // What the background position delivery did since its last line (planning#1317): counts kept on disk and written
  // after an accepted report, so "the phone did not move" and "it could not send" can be told apart from the hub. At
  // most one line per five minutes; never a coordinate or a place. See `personal-device/delivery-log.ts`.
  'personal-device:delivery',
])

/**
 * Scopes a full queue may NOT drop.
 *
 * The queue evicts oldest-first, and the crash verdict is emitted at module
 * scope — the earliest line of the launch — while `cold-query` alone writes
 * several hundred lines in the 30 s that follow, all before `ServerProvider`
 * has restored a token and started the ship timer. Plain oldest-first eviction
 * therefore deletes the launch verdict before anything is ever POSTed. That is
 * not hypothetical: it is why the 2026-08-20 logs show `serverRestored` /
 * `transportCreated` only INSIDE the aggregate `timeline` payload and never as
 * their own lines. A crash report that the crash's own log flood erases would
 * have reproduced the bug it exists to diagnose.
 */
const UNEVICTABLE_SCOPES: ReadonlySet<string> = new Set(['crash'])

/**
 * Bound the queue to `cap`, dropping the oldest — but never a line from an
 * unevictable scope, which is kept in place and costs an extra ordinary line.
 * Order is preserved: the hub reads these as a sequence.
 */
export function trimShipQueue(queue: readonly LogEntry[], cap: number): readonly LogEntry[] {
  if (queue.length <= cap) return queue
  const kept = new Set<number>()
  const protectedIds = queue.filter((e) => UNEVICTABLE_SCOPES.has(e.scope)).slice(-cap)
  for (const e of protectedIds) kept.add(e.id)
  const room = Math.max(0, cap - kept.size)
  for (const e of queue.filter((e) => !kept.has(e.id)).slice(-room)) kept.add(e.id)
  return queue.filter((e) => kept.has(e.id))
}

/** Whether an entry should be queued for the hub. */
export function shouldShip(level: LogLevel, scope: string, isVerbose: boolean): boolean {
  if (NEVER_SHIP_SCOPES.has(scope)) return false
  if (isVerbose) return true
  if (level === 'warn' || level === 'error') return true
  return level === 'info' && ALWAYS_SHIP_SCOPES.has(scope)
}

// ── Ring-buffer store (Settings → Logs reads this) ──────────────────────────

interface LogState {
  readonly entries: readonly LogEntry[]
  readonly clear: () => void
}

export const useLogStore = create<LogState>((set) => ({
  entries: [],
  clear: () => set({ entries: [] }),
}))

function appendEntry(entry: LogEntry): void {
  useLogStore.setState((s) => {
    const base = s.entries.length >= MAX_ENTRIES ? s.entries.slice(s.entries.length - MAX_ENTRIES + 1) : s.entries.slice()
    base.push(entry)
    return { entries: base }
  })
}

// ── Verbosity ───────────────────────────────────────────────────────────────

let verbose = false
export function setLogVerbose(on: boolean): void {
  verbose = on
}
export function isLogVerbose(): boolean {
  return verbose
}

// ── Server shipping (batched, best-effort) ──────────────────────────────────

interface ShipConfig {
  readonly serverUrl: string
  readonly token: string
}
let shipConfig: ShipConfig | null = null
let shipQueue: LogEntry[] = []
let shipTimer: ReturnType<typeof setInterval> | null = null

// ── Client header (what the hub groups a shipped batch by) ──────────────────

/** The hub accepts at most this many characters per `client` field. */
const CLIENT_TOKEN_MAX = 64
const CLIENT_TOKEN_UNSAFE = /[^\w.+:@/-]/g
const CLIENT_PLATFORMS: readonly string[] = ['ios', 'android', 'web']

export interface ClientHeader {
  readonly platform?: string
  readonly appVersion?: string
  readonly sessionId: string
}

/** A `client` field value the hub accepts: `[\w.+:@/-]`, at most 64 characters; `undefined` when nothing is left. */
export function sanitizeClientToken(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const clean = value.replace(CLIENT_TOKEN_UNSAFE, '').slice(0, CLIENT_TOKEN_MAX)
  return clean === '' ? undefined : clean
}

/** Random per app launch, held in memory only: no device identifier, never persisted. */
function mintSessionId(): string {
  const part = (): string => Math.floor(Math.random() * 36 ** 6).toString(36).padStart(6, '0')
  return `${part()}${part()}${part()}`
}

const launchSessionId = mintSessionId()
let clientPlatform: string | undefined
let clientAppVersion: string | undefined

/** Say which platform and app version this launch runs (the native reads live in `app/running-bundle.ts`). */
export function setClientIdentity(identity: { readonly platform?: string; readonly appVersion?: string | null }): void {
  const platform = sanitizeClientToken(identity.platform)
  clientPlatform = platform !== undefined && CLIENT_PLATFORMS.includes(platform) ? platform : undefined
  clientAppVersion = sanitizeClientToken(identity.appVersion)
}

/** The `client` object of every shipped batch. No user: the hub takes it from auth. */
export function buildClientHeader(): ClientHeader {
  return {
    ...(clientPlatform === undefined ? {} : { platform: clientPlatform }),
    ...(clientAppVersion === undefined ? {} : { appVersion: clientAppVersion }),
    sessionId: launchSessionId,
  }
}

/** Point the shipper at the connected server (call on connect; null on sign-out). */
export function configureLogShipping(cfg: ShipConfig | null): void {
  shipConfig = cfg
  if (cfg && shipTimer === null) {
    shipTimer = setInterval(() => {
      void flushShipQueue()
    }, SHIP_INTERVAL_MS)
  } else if (!cfg && shipTimer !== null) {
    clearInterval(shipTimer)
    shipTimer = null
  }
}

// ── Dropped-line counters ───────────────────────────────────────────────────

/** Lines that never reached the hub, by cause. Counters only — no content is kept. */
export interface LogShipStats {
  /** In a batch the hub called malformed (400). */
  readonly invalid: number
  /** Alone in a request the hub still called too large (413). */
  readonly tooLarge: number
  /** Evicted because the queue was full (the hub unreachable or refusing for long). */
  readonly overflow: number
  /** Refused one by one inside a batch the hub otherwise took (`rejected` of a 200). */
  readonly rejectedByHub: number
}

const NO_DROPS: LogShipStats = { invalid: 0, tooLarge: 0, overflow: 0, rejectedByHub: 0 }
let shipStats: LogShipStats = NO_DROPS
let reportedShipStats: LogShipStats = NO_DROPS
let shipStatsReportedAt = Number.NEGATIVE_INFINITY

export function getLogShipStats(): LogShipStats {
  return shipStats
}

function countDropped(cause: keyof LogShipStats, lines: number): void {
  if (lines <= 0) return
  shipStats = { ...shipStats, [cause]: Math.min(shipStats[cause] + lines, Number.MAX_SAFE_INTEGER) }
}

/** One line when the counters moved, rate-limited: a drop is never silent, and never a flood. */
function reportShipStats(): void {
  if (shipStats === reportedShipStats) return
  const now = Date.now()
  if (now - shipStatsReportedAt < SHIP_STATS_REPORT_MS) return
  shipStatsReportedAt = now
  reportedShipStats = shipStats
  emit('info', SHIP_SCOPE, 'log lines dropped before reaching the hub (totals since launch)', shipStats)
}

/** Bound the queue, counting what the bound evicted. */
function boundShipQueue(queue: readonly LogEntry[]): LogEntry[] {
  const bounded = trimShipQueue(queue, SHIP_REQUEUE_CAP)
  countDropped('overflow', queue.length - bounded.length)
  return [...bounded]
}

// ── Flushing ────────────────────────────────────────────────────────────────

/** "Do not send before `until`". `rateLimited` is the hub's own ask (429) and binds a fatal flush too. */
interface ShipGate {
  readonly until: number
  readonly rateLimited: boolean
}
let shipGate: ShipGate | null = null
let shipRefusalStreak = 0
/** Entries per request; halved by a 413, restored by the next accepted batch. */
let shipBatchLimit = SHIP_MAX_BATCH
/**
 * The last answer was a 413. The hub closes the request it refused, so the
 * very next attempt can fail on that dead socket with no status at all; that
 * one failure is read as the same 413, not as "unreachable, send it again".
 */
let shipAfterTooLarge = false
/** Flushes run one at a time, so a requeued batch goes back in front of nothing newer. */
let shipChain: Promise<void> = Promise.resolve()

/**
 * Ship everything queued right now, instead of waiting up to `SHIP_INTERVAL_MS`,
 * and write the file sink out.
 *
 * For the callers that cannot wait: a fatal error, and a background wake the OS may
 * end any moment (`personal-device/delivery-log.ts`). The batching interval is
 * correct for ordinary traffic and fatal for a crash — the lines describing the
 * death sat in this queue while the process was torn down, which is a large
 * part of why the 2026-08-20 restarts had no trail. See `lib/crash-reporter.ts`.
 *
 * It goes out inside this client's own backoff (the hub failed a moment ago;
 * this process may not get a later chance) but never inside a rate limit.
 */
export async function flushLogsNow(): Promise<void> {
  await Promise.all([flushShipQueue(true), flushLogFile()])
}

function flushShipQueue(urgent = false): Promise<void> {
  shipChain = shipChain.then(() => shipOneBatch(urgent)).catch(() => undefined)
  return shipChain
}

/** How many entries of an accepted batch the hub said it refused; 0 when it did not say. */
async function readRejectedCount(res: Response): Promise<number> {
  try {
    const body: unknown = await res.json()
    const rejected: unknown = typeof body === 'object' && body !== null ? Reflect.get(body, 'rejected') : undefined
    return typeof rejected === 'number' && Number.isFinite(rejected) && rejected > 0 ? Math.floor(rejected) : 0
  } catch {
    return 0
  }
}

async function shipOneBatch(urgent: boolean): Promise<void> {
  const cfg = shipConfig
  if (!cfg || shipQueue.length === 0) return
  const gate = shipGate
  if (gate !== null && Date.now() < gate.until && (gate.rateLimited || !urgent)) return
  const batch = takeShipBatch(shipQueue, shipBatchLimit, SHIP_MAX_BATCH_CHARS)
  shipQueue = shipQueue.slice(batch.entries.length)
  const requeue = (): void => {
    shipQueue = boundShipQueue(batch.entries.concat(shipQueue))
  }
  /** Too large as sent: the same lines go again in a batch half the size on the
   *  next flush; a line that does not fit alone cannot be sent at all. */
  const shrink = (): void => {
    if (batch.entries.length <= 1) {
      countDropped('tooLarge', batch.entries.length)
    } else {
      shipBatchLimit = Math.ceil(batch.entries.length / 2)
      requeue()
    }
  }
  // The entries were serialised once, to size the batch; the envelope is assembled around them.
  // i18n-ok: wire format, never shown
  const body = `{"source":"app","client":${JSON.stringify(buildClientHeader())},"entries":[${batch.parts.join(',')}]}`
  if (utf8Length(body) > SHIP_BODY_MAX_BYTES) {
    // Known refusal: the hub would answer 413 from the length alone and drop
    // the connection, which this client could not tell from being offline.
    shrink()
    reportShipStats()
    return
  }
  const afterTooLarge = shipAfterTooLarge
  shipAfterTooLarge = false
  let verdict: ShipVerdict
  try {
    const base = cfg.serverUrl.replace(/\/+$/, '')
    // octet-stream so the hub's Fastify leaves the body unparsed and the
    // data-plane reverse-proxy can pipe it to the addon (see main.ts parser).
    const res = await fetch(`${base}/addon/stream-broker/clientlog/`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', Authorization: `Bearer ${cfg.token}` },
      body,
    })
    verdict = classifyShipStatus(res.status, res.headers.get('retry-after'))
    if (verdict.kind === 'ok') countDropped('rejectedByHub', await readRejectedCount(res))
  } catch {
    if (afterTooLarge) {
      shrink()
    } else {
      // The request never got an answer — requeue (bounded) so recent logs are
      // not lost. No gate: the ship interval is already the retry cadence.
      requeue()
    }
    reportShipStats()
    return
  }
  switch (verdict.kind) {
    case 'ok':
      shipGate = null
      shipRefusalStreak = 0
      shipBatchLimit = SHIP_MAX_BATCH
      break
    case 'drop':
      countDropped('invalid', batch.entries.length)
      break
    case 'split':
      shipAfterTooLarge = true
      shrink()
      break
    case 'retry':
      shipRefusalStreak += 1
      shipGate = {
        until: Date.now() + shipBackoffMs(shipRefusalStreak, verdict.retryAfterMs),
        rateLimited: verdict.rateLimited,
      }
      requeue()
      break
  }
  reportShipStats()
}

// ── File sink (native) ──────────────────────────────────────────────────────

/** Where every kept entry also goes, beside the ring buffer. One at most. */
export interface LogSink {
  /** Synchronous and cheap: it runs inside every `log.*` call. Must not throw. */
  readonly write: (entry: LogEntry) => void
  /** Persist what `write` buffered. */
  readonly flush: () => Promise<void>
}

let logSink: LogSink | null = null

/** Register the sink and hand it what was logged before it existed (module-scope lines of the launch). */
export function setLogSink(sink: LogSink | null): void {
  logSink = sink
  if (sink === null) return
  for (const entry of useLogStore.getState().entries) sink.write(entry)
}

/** The log on the phone only: for a wake that must not start another request (`personal-device/direct-hub.ts`). */
export async function flushLogFile(): Promise<void> {
  try {
    await logSink?.flush()
  } catch {
    // The sink reports its own failures; a flush must never fail a caller.
  }
}

// ── Emit ────────────────────────────────────────────────────────────────────

let idCounter = 0

/** Make `data` JSON-safe once, at capture time, so the store + shipper never
 *  throw on a circular / non-serialisable payload. */
function safeData(d: unknown): unknown {
  if (d === undefined) return undefined
  try {
    JSON.stringify(d)
    return d
  } catch {
    return String(d)
  }
}

function emit(level: LogLevel, scope: string, msg: string, data?: unknown): void {
  if (level === 'debug' && !verbose) return
  const entry: LogEntry = { id: ++idCounter, ts: Date.now(), level, scope, msg, data: safeData(data) }
  appendEntry(entry)
  try {
    logSink?.write(entry)
  } catch {
    // A broken sink must not cost the line its place in the buffer or the queue.
  }
  if (shouldShip(level, scope, verbose)) {
    shipQueue.push(entry)
    if (shipQueue.length > SHIP_REQUEUE_CAP) shipQueue = boundShipQueue(shipQueue)
  }
}

export const log = {
  debug: (scope: string, msg: string, data?: unknown): void => emit('debug', scope, msg, data),
  info: (scope: string, msg: string, data?: unknown): void => emit('info', scope, msg, data),
  warn: (scope: string, msg: string, data?: unknown): void => emit('warn', scope, msg, data),
  error: (scope: string, msg: string, data?: unknown): void => emit('error', scope, msg, data),
}

// ── Formatting helpers (Settings → Logs export) ─────────────────────────────

/** One-line text form of an entry (for the export action / copy). `withDate`
 *  keeps the day, for a file that spans several. */
export function logEntryToLine(e: LogEntry, withDate = false): string {
  const iso = new Date(e.ts).toISOString()
  const t = withDate ? iso : iso.slice(11, 23)
  const d = e.data !== undefined ? ' ' + safeJsonString(e.data) : ''
  return `${t} ${e.level.toUpperCase().padEnd(5)} [${e.scope}] ${e.msg}${d}`
}

function safeJsonString(v: unknown): string {
  try {
    return JSON.stringify(v)
  } catch {
    return String(v)
  }
}
