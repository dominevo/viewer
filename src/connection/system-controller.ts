// i18n-ok-file: transport and diagnostic messages, logged and reported to the hub; a screen shows its own translated copy
import { createSystem, type CredentialRefreshReason, type System } from '@dominevo/sdk'
import { isUnauthorizedError } from '../auth/unauthorized.js'
import { watchSessionEndedClose } from '../auth/session-ended.js'
import { shouldRerace, isStaleSwitchClose, type ConnState } from './recheck-policy.js'
import {
  decideResumeProbe,
  RESUME_PROBE_DEADLINE_MS,
  type ResumeProbeOutcome,
} from './resume-probe.js'
import {
  decideBackgroundSuspend,
  decideForegroundAction,
  type BackgroundResumeOutcome,
  type SuspendDecision,
} from './background-suspend.js'
import {
  LifecycleTracker,
  traceBackgroundResume,
  traceBackgroundSuspend,
  traceCandidateProbe,
  traceCandidateResult,
  traceConnection,
  traceRace,
  traceResumeProbe,
    traceRoute,
    traceDiscoveryUnanswered,
    traceReconnectPass,
    traceStaleSwitchClose,
    traceSwitchDropped,
} from './lifecycle-trace.js'
import {
  NETWORK_CHANGE_MS,
  mayAskUnprompted,
  rebuildWaitMs,
  stallDelayMs,
  type ReconnectOutcome,
  type ReconnectTrigger,
} from './reconnect-stall.js'
import { markBoot } from './boot-timeline.js'
import { judgeProfileAddress, type ProfileAddressVerdict } from './profile-address.js'
import { hubLanguage } from './hub-language.js'
import {
  classifySecureTwinFailure,
  isUnfinishedProbe,
  probeCandidates,
  raceCandidates,
  type CandidateProbeDeps,
  type CandidateProbeResult,
  type CandidateRaceOutcome,
} from './candidate-probe.js'
import {
  describeRoute,
  normaliseBaseUrl,
  type RouteDescription,
  type RouteReason,
} from './route-channel.js'
// A pure module (no react, no react-native, no provider) — the same bound the
// data layer puts on a hub that never answers, reused rather than rewritten.
import { isQueryDeadlineError, withQueryDeadline } from '../data/query-deadline.js'
import {
  preferredRouteFailure,
  racePreferred,
  type PreferredRouteFailure,
} from './preferred-race.js'
import {
  currentPageProtocol,
  discoverEndpoints,
  dropMixedContentUrls,
  dropUnverifiedPortEndpoints,
  endpointsToCandidates,
  isIpv6Url,
  isMixedContentUrl,
  parsePortScheme,
  type DiscoveredEndpoint,
  type PortTrust,
  withSecureLanTwins,
} from './endpoint-discovery.js'

const RACE_TIMEOUT_MS = 1500

/**
 * How long a route pass waits for the hub's endpoint list. The query rides the
 * socket, and on one that just dropped it is queued until the socket is back:
 * unbounded, it kept the pass open, and a pass that is open is the one every
 * later pass joins.
 */
const DISCOVERY_DEADLINE_MS = 8_000

/**
 * The reasons a route pass runs. The socket stayed down (`reconnect-stall.ts`):
 * `stalled` = the app asks on its own, `retry` = the person asked.
 */
type RoutePassReason = 'connect' | 'recovery' | 'reprobe' | 'pin' | 'stalled' | 'retry'

/** A timer of the stall watch. */
type StallTimer = ReturnType<typeof setTimeout>

/** Why a pin was refused: plain http on an https page, or an IPv6 URL the hub never advertised. */
export type PinRefusal = 'mixed-content' | 'unknown-ipv6'

/** What `setPinnedRouteUrl` did with the operator's choice. */
export type PinRouteOutcome =
  | { readonly kind: 'applied' }
  | { readonly kind: 'refused'; readonly reason: PinRefusal }

/**
 * What a return to the foreground did — the two halves of the same question,
 * under one name because the caller asks it once. `ResumeProbeOutcome` covers
 * a socket we did not close; `BackgroundResumeOutcome` covers one we did.
 */
export type ForegroundOutcome = ResumeProbeOutcome | BackgroundResumeOutcome


/** One or more plain requests to the hub, outside the socket. */
export interface HubRequestClient {
  readonly trpcClient: System['trpcClient']
  readonly close: () => void
}

export interface SystemControllerConfig {
  readonly serverUrl: string
  readonly token?: string
  /**
   * The live access token, read when the System is BUILT. `token` is the
   * session token the transport is keyed by (a renewal must not redial), so on
   * a cold start with an expired one a System that mounts mid-refresh would
   * otherwise handshake anonymously. `null` / omitted = use `token`.
   */
  readonly getLiveToken?: () => string | null
  /**
   * Renew the session before the SDK handshakes with an expired token, or
   * after the hub closed a socket 4401. Must resolve once the renewed token is
   * installed on the System (`setToken`) — it must not reconnect.
   */
  readonly refreshCredential?: (reason: CredentialRefreshReason) => Promise<void>
  /** LAN-first candidate base URLs to race for the fastest control-plane route.
   *  Seeded from the last session's persisted hub endpoints (plus `serverUrl`). */
  readonly candidates: readonly string[]
  /**
   * The person's preferred base URL. Every route pass asks it first and goes on
   * with the usual race when it does not answer (`preferred-race.ts`).
   * `null` / omitted = automatic.
   */
  readonly pinnedRouteUrl?: string | null
  /**
   * Called after each successful endpoint probe with the hub's freshly-advertised
   * endpoints. The host persists them (so next launch seeds the race) and surfaces
   * them in Settings. Never called with an empty list (no probe → no callback).
   */
  readonly onEndpointsDiscovered?: (endpoints: readonly DiscoveredEndpoint[]) => void
  /**
   * Called once the route pass settles with what the hub's announcement says
   * about the saved profile's own address (`profile-address.ts`). The host
   * persists a `replace` / `dead` verdict; `keep` clears a stale flag.
   */
  readonly onProfileAddress?: (verdict: ProfileAddressVerdict) => void
  /**
   * The candidate race, injectable.
   *
   * The controller's other I/O already arrives through seams; this one exists
   * because the race is now OURS rather than the SDK's, and a test that has to
   * stub global `fetch` to exercise a routing decision ends up asserting on the
   * number of HTTP calls a race happens to make instead of on the decision.
   * Defaults to the real prober against `/health`.
   */
  readonly raceCandidatesImpl?: (
    urls: readonly string[],
    timeoutMs: number,
    onLate?: (results: readonly CandidateProbeResult[]) => void,
  ) => Promise<CandidateRaceOutcome>
  /** Test seam. Production uses `Date.now`. */
  readonly now?: () => number
  /**
   * The serving page's protocol, `null` off-browser. Omitted = read from
   * `location`. From an `https:` page no plain-`http:` candidate is raced or
   * pinned — see `isMixedContentUrl`.
   */
  readonly pageProtocol?: string | null
}

/** What a session renewal may touch on the live System (see `getRenewableSystem`). */
export interface RenewableSystem {
  readonly serverUrl: string
  readonly trpcClient: unknown
  setToken(token: string): void
  reconnect(): void
  isSocketTokenStale(): boolean
}

/** Owns the live `System` transport: creates it for the active server, then
 *  continuously evaluates the fastest route (LAN vs remote) and pivots the
 *  transport onto the winner — on connect and on every connection recovery. It
 *  also probes the hub for its advertised endpoints and folds new LAN routes
 *  into the candidate set automatically. */
export class SystemController {
  private system: System | null = null
  /** Stops the session-ended watch on the socket it was attached to. */
  private socketWatch: { readonly client: object; readonly stop: () => void } | null = null
  private prevState: ConnState = 'connecting'
  /** Timeline of state changes — the connection layer wrote no logs at all,
   *  which is why "comes back from background stuck on loading" could not be
   *  told apart from three different faults. See `lifecycle-trace.ts`. */
  private readonly tracker = new LifecycleTracker('connecting')
  /** Live candidate set — seeded from config, grown by endpoint discovery. */
  private candidates: string[]
  /** The in-flight route-optimisation pass, or null. Single-flight: a recovery
   *  that lands while the connect-time pass is still running joins it. */
  private routePass: Promise<void> | null = null
  /** Secure-twin candidates whose failure was already logged this session. */
  private readonly loggedSecureTwinFailures = new Set<string>()
  /** True between OUR `switchServerUrl` and the `connected` it produces. The
   *  SDK cannot tell the host "this drop was yours", so we remember. */
  private selfSwitchPending = false
  /** Wallclock of the `connected` echo from our last switch. The previous
   *  socket's `onClose` arrives after that echo and must not flip us offline. */
  private selfSwitchConnectedAtMs: number | null = null
  /** Last endpoints the hub advertised — what turns a URL into a NAMED channel
   *  ("LAN — eth0", "Public tunnel") instead of a string to squint at. */
  private lastEndpoints: readonly DiscoveredEndpoint[] = []
  /** What the last race measured for the CONFIGURED url, and whether any other
   *  candidate won it — the evidence `judgeProfileAddress` needs. */
  private serverUrlProbe: CandidateProbeResult | null = null
  private raceReachedHub = false
  /** Counts the races: a late answer belongs to the last one or to nothing. */
  private raceSeq = 0
  /** Counts the changes of the preferred route: a pass started before one decides nothing. */
  private preferenceSeq = 0
  /** What the hub announced on the last discovery. */
  private lastAnnounced: readonly DiscoveredEndpoint[] = []
  /** The preferred address the last pass could not reach, and what is known about why. */
  private unanswered: { readonly url: string; readonly kind: PreferredRouteFailure } | null = null
  /** The preferred route, or `null` for the usual fastest-wins race. */
  private pinnedRouteUrl: string | null
  /** `https:` on the hosted PWA, `null` on native. See `isMixedContentUrl`. */
  private readonly pageProtocol: string | null
  /**
   * The route in use, and WHY.
   *
   * Seeded with the configured URL and `initial` rather than left null: the app
   * is on a route from the first request, and a null here would make the window
   * before the first race — the slowest part of a cold launch — the one window
   * with no answer.
   */
  private route: RouteDescription

  /**
   * True between OUR background close and the foreground that reopens it.
   *
   * The same idea as `selfSwitchPending`: the SDK cannot tell the host "this
   * drop was yours", so we remember. While it is set, transport events are
   * recorded and NOT surfaced — the app has no socket because it decided not
   * to, and a `disconnected` here would arm the offline banner for a departure
   * the operator made on purpose.
   */
  private suspended = false
  /** When that close happened — `backgroundMs` on the resume line. */
  private suspendedAtMs: number | null = null

  /** The wait before the next pass of a socket that stays down, or null. */
  private stallTimer: StallTimer | null = null
  /** Passes run since the socket went down; the pause grows with it. */
  private stallAttempt = 0
  /** What started the current wait: the `trigger` of the first pass after it. */
  private stallTrigger: ReconnectTrigger = 'drop'
  /** True while such a pass runs. */
  private stallPassRunning = false
  /** True while the running pass hides "offline": the first after a drop, or a Retry's. */
  private stallHidesOffline = false
  /** A pass has already ended since the socket went down: "offline" stays put from then on. */
  private stallPassEnded = false
  /** Did the last race of the running pass get an answer? */
  private stallRaceAnswered = false
  /** A pass has run since the socket went down: the connection that ends it is owed an ordinary pass. */
  private stallOwesRecovery = false
  /** Since when nothing has connected, counted again from each rebuild; null while the socket is up. */
  private quietSinceMs: number | null = null
  /** Rebuilds on the address in use since the socket was last up (`rebuildWaitMs`). */
  private rebuilds = 0
  /** False while the pass in flight is one for a socket that is down: fewer addresses, no discovery. */
  private routePassOrdinary = true

  /** Optional observer of connection-state changes (e.g. to mirror into React
   *  state). Part of the public contract — set it before `connect()`. */
  onStateChange?: (state: ConnState) => void

  /** Invoked when the hub rejects the session as UNAUTHORIZED (expired /
   *  revoked token) during the connect-time readiness probe. The host clears
   *  the stale token so the auth gate returns to login. (FIX 1) */
  onUnauthorized?: () => void

  constructor(private readonly config: SystemControllerConfig) {
    this.pageProtocol =
      config.pageProtocol === undefined ? currentPageProtocol() : config.pageProtocol
    this.candidates = dropMixedContentUrls(config.candidates, this.pageProtocol)
    const storedPin = config.pinnedRouteUrl ?? null
    const pin =
      storedPin !== null && isMixedContentUrl(storedPin, this.pageProtocol) ? null : storedPin
    // Ignore a leftover IPv6 pin only when that URL is not among the race
    // candidates. An operator-enabled IPv6 viewer URL is a real candidate.
    this.pinnedRouteUrl =
      pin !== null && isIpv6Url(pin) && !this.candidates.includes(pin) ? null : pin
    this.route = describeRoute(config.serverUrl, [], 'initial')
  }

  /**
   * Adopt a route and SAY SO.
   *
   * Every path that can change (or confirm) the route funnels through here, so
   * there is exactly one place that can be wrong and exactly one line shape to
   * grep. The line is emitted even when nothing changed: "still on the tunnel,
   * because the candidate set was unchanged" is the answer to the operator's
   * question, and a log that only speaks on change cannot give it.
   */
  private adoptRoute(url: string, reason: RouteReason): void {
    // `unchanged` is a NON-DECISION: it means no re-race ran because the hub
    // advertised the same candidates as last time. Letting it overwrite the
    // reason on a URL that has not moved would erase the actual decision —
    // every launch would end up reading "unchanged", which is the shape of
    // answer that made this question unanswerable in the first place.
    const sameUrl = normaliseBaseUrl(url) === this.route.url
    const effective = reason === 'unchanged' && sameUrl ? this.route.reason : reason
    this.route = describeRoute(url, this.lastEndpoints, effective)
    traceRoute(this.route)
  }

  /**
   * Attach both observers and get back a detach function. Detach BEFORE
   * `dispose()`: closing the `System` fires a final synchronous
   * `'disconnected'` through `onStateChange` (WS onClose), and routing that
   * teardown echo into an observer that has already been cleaned up is how
   * the post-login "stuck offline" latch happened. Detaching is a no-op if a
   * different observer pair has been attached since (last writer wins).
   */
  subscribe(observers: {
    onStateChange: (state: ConnState) => void
    onUnauthorized: () => void
  }): () => void {
    this.onStateChange = observers.onStateChange
    this.onUnauthorized = observers.onUnauthorized
    return () => {
      if (this.onStateChange === observers.onStateChange) this.onStateChange = undefined
      if (this.onUnauthorized === observers.onUnauthorized) this.onUnauthorized = undefined
    }
  }

  /**
   * Bring the transport up. Resolves as soon as a transport EXISTS — it does
   * not wait for the route to be optimised.
   *
   * Route selection used to run inline here: `await race()` then
   * `await discoverAndApply()` (which races again). Counted on a faithful fake
   * (`__tests__/connect-waterfall.spec.ts`), a cold launch ran FOUR
   * `raceFastestEndpoint` passes and TWO authenticated `getConnectionEndpoints`
   * round-trips before this promise settled, and every screen's first query
   * sits behind the connection state those produce. The app does not need the
   * FASTEST route to show a picture; it needs A route. So the optimisation is
   * started here and left to run behind the first frame.
   *
   * Await `routeSettled()` if you genuinely need the final route.
   */
  async connect(): Promise<void> {
    this.system = createSystem({
      serverUrl: this.config.serverUrl,
      token: this.config.getLiveToken?.() ?? this.config.token,
      refreshCredential: this.config.refreshCredential,
      getLanguage: hubLanguage,
      onConnectionChange: (state) => void this.handleStateChange(state as ConnState),
    })
    this.watchSocketForSessionEnd()
    markBoot('transportCreated', { candidates: this.candidates.length })
    // Baseline the state to 'connected' BEFORE the connect-time race so the SDK's
    // immediate 'connected' event does not trigger a second concurrent race.
    this.prevState = 'connected'
    // Off the critical path, both of them. `verifySession` drives the mirrored
    // connection state (and the 401 handoff) through the same callbacks; the
    // route optimisation pivots the transport underneath it if a faster route
    // exists.
    void this.optimiseRoute('connect')
    // Authoritatively confirm the session is live so the mirrored connection
    // state reflects reality even if the SDK's 'connected' event was missed
    // (→ FIX 4: no more stuck-on-"offline" right after login), and route an
    // expired/revoked token to the central 401 handler instead of a silent
    // "offline". Fire-and-forget — it drives state via the same callbacks.
    void this.verifySession()
  }

  /** Confirm the transport is authenticated (`auth.me` round-trip). Success →
   *  emit 'connected'; UNAUTHORIZED → hand off to `onUnauthorized`; any other
   *  failure → 'disconnected'. Guards against a stale system after dispose. */
  private async verifySession(): Promise<void> {
    const system = this.system
    if (!system) return
    try {
      await system.awaitConnected()
      if (this.system === system) {
        markBoot('transportReady')
        this.onStateChange?.('connected')
      }
    } catch (err) {
      if (isUnauthorizedError(err)) {
        this.onUnauthorized?.()
        return
      }
      // A probe that failed because WE tore the socket down mid-flight is not
      // an offline hub. `switchServerUrl` disposes the tRPC client the probe
      // was issued on, so its `auth.me` rejects — reporting that as
      // 'disconnected' would announce a fault we caused on purpose.
      if (this.selfSwitchPending) return
      if (this.system === system) this.onStateChange?.('disconnected')
    }
  }

  /** React to an SDK connection-state change; re-race + re-probe on recovery. */
  async handleStateChange(next: ConnState): Promise<void> {
    // `reconnect()` rebuilds the socket: follow it.
    this.watchSocketForSessionEnd()
    // A drop we caused on the way into the background. Recorded — the timeline
    // must still show the socket going down — but not surfaced and not raced:
    // there is nobody looking at the screen, and the state the app comes back
    // to must be "reconnecting", never "offline". Cleared by
    // `handleForeground`, so this is a window, not a latch.
    if (this.suspended) {
      this.prevState = 'connecting'
      traceConnection(this.tracker.transition(next), { suspended: true, surfaced: false })
      return
    }
    const prev = this.prevState
    this.prevState = next
    const nowMs = this.config.now?.() ?? Date.now()
    // Our OWN `switchServerUrl` emits `connecting` → `connected` (the SDK's
    // `reconnect()` tears the socket down and rebuilds it). That echo is not a
    // network change — it is the change we just asked for — and treating it as
    // a recovery re-races and re-probes in response to the previous race's
    // result. That feedback loop is where three of the four cold-launch races
    // came from.
    //
    // The flag is armed by `switchServerUrl` and disarmed by the FIRST terminal
    // state after it — `connected` (the switch worked, suppress this one
    // re-race) or `disconnected` (the switch failed, and the recovery that
    // follows is genuine). Only the intermediate `connecting` keeps it armed.
    // Disarming solely on `connected` would latch forever the day a switch
    // lands on a URL that never opens, and silently disable route recovery for
    // the rest of the session — the same shape as the stale-timer latch the
    // OfflineDebouncer exists to prevent.
    const wasSelfSwitch = this.selfSwitchPending
    if (wasSelfSwitch && next !== 'connecting') this.selfSwitchPending = false
    if (wasSelfSwitch && next === 'disconnected') {
      traceSwitchDropped(this.system?.serverUrl ?? this.route.url, this.pinnedRouteUrl)
    }
    const selfSwitchEcho = wasSelfSwitch && next === 'connected'
    if (selfSwitchEcho) this.selfSwitchConnectedAtMs = nowMs
    // The previous WS `onClose` is async. After a successful switch it lands
    // as connected → disconnected with selfSwitchEcho already false (the flag
    // disarmed on `connected`). Health is still 3/3 and in-flight tRPC still
    // succeeds — only the UI goes offline, because queries gate on this state.
    if (next === 'disconnected' && isStaleSwitchClose(this.selfSwitchConnectedAtMs, nowMs)) {
      this.prevState = prev
      traceStaleSwitchClose(
        this.system?.serverUrl ?? this.route.url,
        nowMs - (this.selfSwitchConnectedAtMs ?? nowMs),
      )
      return
    }
    // A pass for a socket that is down asked fewer addresses and read no
    // endpoint list. Whoever made the connection that ends it — that pass, a
    // Retry, the transport — it is followed by one ordinary pass. The switch
    // that pass makes is an echo like any other and owes nothing.
    const owed = next === 'connected' && this.stallOwesRecovery
    const rerace = (shouldRerace(prev, next) && !selfSwitchEcho) || owed
    // `heldMs` separates "held for an hour, dropped the moment the app woke"
    // from "flapping every few seconds" — the same symptom, different faults.
    traceConnection(this.tracker.transition(next), { rerace, selfSwitchEcho })
    // Down: start counting, unless already counting. Up: the watch ends. Our
    // own switch or a token renewal is up again long before the wait ends.
    if (next === 'connected') this.stopStallWatch()
    else this.watchStall('drop', false)
    // A pass is asking the other addresses: "offline" is not known yet.
    this.onStateChange?.(this.stallHidesOffline && next === 'disconnected' ? 'connecting' : next)
    if (rerace) await this.optimiseRoute('recovery')
  }

  /**
   * Pick the best route and adopt it: race the known candidates, then refresh
   * the candidate set from the hub and race again ONLY if that set actually
   * changed.
   *
   * Single-flight. Concurrent callers (the connect-time call and a recovery
   * that lands while it is still running) join the in-flight pass instead of
   * starting a competing one — two races over the same candidates cannot
   * disagree usefully, and the loser's `switchServerUrl` is a second transport
   * teardown for nothing.
   *
   * One exception: a pass for a socket that is down (`stalled`, `retry`) is
   * not an ordinary one — it reads no endpoint list, because a socket that is
   * down cannot carry the query, and `stalled` asks fewer addresses. An
   * ordinary caller (a recovery, an address picked in Settings) does not join
   * it: its own pass runs after it.
   */
  private async optimiseRoute(reason: RoutePassReason): Promise<void> {
    const ordinary = reason !== 'stalled' && reason !== 'retry'
    for (let inFlight = this.routePass; inFlight !== null; inFlight = this.routePass) {
      if (this.routePassOrdinary || !ordinary) return inFlight
      await inFlight.catch(() => undefined)
    }
    const pass = (async () => {
      try {
        let why: RoutePassReason = reason
        const unprompted = reason === 'stalled'
        let seq: number
        do {
          seq = this.preferenceSeq
          await this.race(why, unprompted)
          if (ordinary) await this.discoverAndApply(seq)
          why = 'pin'
          // The preference changed while this ran: the new choice gets its own
          // — from the ordinary pass of whoever changed it, when this is not one.
        } while (ordinary && seq !== this.preferenceSeq && this.system !== null)
      } finally {
        this.routePass = null
      }
    })()
    this.routePass = pass
    this.routePassOrdinary = ordinary
    return pass
  }

  /** Resolves when the in-flight route optimisation finishes (diagnostics and
   *  tests — nothing on the boot path may await this). */
  async routeSettled(): Promise<void> {
    await this.routePass
  }

  private async race(reason: string, unprompted = false): Promise<void> {
    const chosen = this.pinnedRouteUrl
    const preference = this.preferenceSeq
    if (!this.system) return
    // A pass nobody asked for offers the session only to an https address or
    // to the one already in use (`mayAskUnprompted`) — the preferred one too.
    const inUse = normaliseBaseUrl(this.system.serverUrl)
    const allowed = (url: string): boolean => !unprompted || mayAskUnprompted(normaliseBaseUrl(url), inUse)
    const preferred = chosen !== null && allowed(chosen) ? chosen : null
    const others = this.candidates.filter((u) => normaliseBaseUrl(u) !== chosen && allowed(u))
    if (preferred === null && others.length === 0) return
    // A race that starts and never ends is one of the shapes behind "stuck on
    // loading" — so both ends are logged, and a `start` with no matching line
    // IS the finding.
    traceRace(
      'start',
      preferred === null
        ? { candidates: others.length, reason }
        : { candidates: 1, reason, step: 'preferred', pinned: preferred, others: others.length },
    )
    // NOT the SDK's `raceFastestEndpoint`: it probes `/trpc/health` with a GET,
    // which the tRPC plugin answers 404 (there is no `health` procedure), so
    // every probe rejects and the race has been returning null for every client
    // on every channel. `raceCandidates` asks `/health` — which exists — and
    // keeps the losers, which ARE the diagnosis. See `candidate-probe.ts`.
    const seq = ++this.raceSeq
    const onLate = (all: readonly CandidateProbeResult[]): void => {
      void running.then(({ results }) => {
        const left = new Set(results.filter(isUnfinishedProbe).map((r) => r.url))
        this.traceProbes(all.filter((r) => left.has(r.url)), all, reason)
        // A later race has its own evidence, and a pass still running reports when it ends.
        if (seq !== this.raceSeq || this.system === null) return
        this.serverUrlProbe = this.configuredProbe(all)
        if (this.routePass === null) this.reportProfileAddress()
      })
    }
    const running: Promise<CandidateRaceOutcome> =
      preferred === null
        ? this.runRace(others, RACE_TIMEOUT_MS, onLate)
        : racePreferred({
            preferred,
            others,
            run: (urls, late) => this.runRace(urls, RACE_TIMEOUT_MS, late),
            onLate,
            onFallbackStart: (failed) =>
              traceRace('start', {
                candidates: others.length,
                reason,
                step: 'fallback',
                preferred: failed ? 'failed' : 'silent',
              }),
          })
    const outcome = await running
    const winner = outcome.winner
    this.stallRaceAnswered = winner !== null
    // Every probe, including the winner. Skipping the winner hid the TestFlight
    // shape "health 200 then the WebSocket dies" — Settings then reads as
    // "IPv6 doesn't work" with no line saying /health actually answered.
    // One still in flight is named when it settles.
    this.traceProbes(outcome.results.filter((r) => !isUnfinishedProbe(r)), outcome.results, reason)
    // Asked for another choice in the meantime: what was measured decides nothing.
    if (preference !== this.preferenceSeq) {
      traceRace('failed', { reason, superseded: true })
      return
    }
    const configured = normaliseBaseUrl(this.config.serverUrl)
    this.serverUrlProbe = this.configuredProbe(outcome.results)
    this.raceReachedHub = winner !== null && normaliseBaseUrl(winner) !== configured
    const tookPreferred = preferred !== null && winner !== null && normaliseBaseUrl(winner) === preferred
    if (preferred !== null) {
      const own = outcome.results.find((r) => r.url === preferred)
      const kind = own === undefined ? null : preferredRouteFailure(own)
      this.unanswered = kind === null ? null : { url: preferred, kind }
    }
    const step = preferred === null ? {} : { step: tookPreferred ? 'preferred' : 'fallback' }
    // Re-check `this.system`: dispose() may have nulled it during the await.
    if (winner && this.system) {
      markBoot('routeDecided', { reason })
      const moved = this.moveTo(this.system, winner, reason === 'stalled' || reason === 'retry')
      // Held back: the route in use and its label stay as they are.
      if (moved === null) {
        traceRace('failed', { reason, suspended: true, winner, ...step })
        return
      }
      const { changed, rebuilt } = moved
      traceRace('won', {
        winner,
        switched: changed,
        rebuilt,
        reason,
        ms: outcome.results.find((r) => r.url === winner)?.ms ?? null,
        ...step,
      })
      this.adoptRoute(winner, chosen === null ? 'race-won' : tookPreferred ? 'pinned' : 'preferred-fallback')
    } else {
      traceRace('failed', { hadWinner: winner !== null, disposed: this.system === null, reason, ...step })
      const system = this.system
      if (system === null) {
        // Disposed mid-race: nothing was decided and nothing is in use. Naming
        // the configured URL here would claim a route the app is not on.
        this.adoptRoute(this.config.serverUrl, 'disposed')
        return
      }
      // No candidate answered. The transport stays where it is — which is a
      // FALLBACK, not a choice, and the two used to be written down identically.
      this.adoptRoute(system.serverUrl, 'no-winner')
    }
  }

  /**
   * Put the transport on `winner`, rebuilding a dead socket that is already
   * addressed to it. `null` while the app is suspended: we closed the socket, and
   * a switch would open one nobody reads. The return runs its own pass.
   */
  private moveTo(
    system: System,
    winner: string,
    socketDown = false,
  ): { readonly changed: boolean; readonly rebuilt: boolean } | null {
    if (this.suspended) return null
    const changed = winner.replace(/\/+$/, '') !== system.serverUrl.replace(/\/+$/, '')
    // The address in use answered while its socket is down. The transport is
    // redialling it and does not say when, so a pass for a socket that is down
    // rebuilds only after a time without a connection (`rebuildWaitMs`). A pass
    // somebody asked for in Settings rebuilds at once, as it always did.
    const nowMs = this.nowMs()
    const tooSoon = socketDown && nowMs - (this.quietSinceMs ?? nowMs) < rebuildWaitMs(this.rebuilds)
    const rebuilt = !changed && this.prevState !== 'connected' && !tooSoon
    if (changed) {
      // Arm BEFORE the call: `switchServerUrl` emits 'connecting'
      // synchronously from inside it.
      this.selfSwitchPending = true
      markBoot('routeSwitched', { winner })
      system.switchServerUrl(winner)
    } else if (rebuilt) {
      // `switchServerUrl` is a no-op when the URL matches, so a re-probe that
      // re-elects LAN while the WS is down would leave the dead socket in
      // place. Force a rebuild against the same URL.
      this.selfSwitchPending = true
      this.rebuild(system)
    } else {
      system.switchServerUrl(winner)
    }
    return { changed, rebuilt }
  }

  /** Rebuild the socket on the address in use, and count it: the next one waits for it. */
  private rebuild(system: System): void {
    this.rebuilds += 1
    this.quietSinceMs = this.nowMs()
    system.reconnect()
  }

  private nowMs(): number {
    return this.config.now?.() ?? Date.now()
  }

  private traceProbes(settled: readonly CandidateProbeResult[], all: readonly CandidateProbeResult[], reason: string): void {
    for (const r of settled) {
      traceCandidateResult(r, {
        trigger: reason,
        pinned: this.pinnedRouteUrl,
        channel: describeRoute(r.url, this.lastEndpoints, 'initial').channel,
      })
    }
    this.traceSecureTwinFailures(all)
  }

  /** What a race measured for the profile's own URL. Not answered YET is no evidence against it. */
  private configuredProbe(results: readonly CandidateProbeResult[]): CandidateProbeResult | null {
    const configured = normaliseBaseUrl(this.config.serverUrl)
    const own = results.find((r) => normaliseBaseUrl(r.url) === configured)
    return own === undefined || isUnfinishedProbe(own) ? null : own
  }

  /**
   * Say, ONCE per session and candidate, why a secure twin (the hub's LAN
   * `https://` address, D859) lost: `tls-untrusted` (the host answers, the
   * certificate is not one this phone trusts — install the hub's CA) or
   * `unreachable`. The race already carries on with the other candidates; this
   * line only keeps the failure from being an unexplained gap, and from being
   * repeated on every re-race.
   */
  private traceSecureTwinFailures(results: readonly CandidateProbeResult[]): void {
    for (const r of results) {
      const reason = classifySecureTwinFailure(r, results)
      if (reason === null || this.loggedSecureTwinFailures.has(r.url)) continue
      this.loggedSecureTwinFailures.add(r.url)
      traceCandidateProbe({
        trigger: 'secure-twin-failed',
        url: r.url,
        reason,
        error: r.error,
        note: 'the plain-http candidate of the same host keeps racing; this one is skipped',
      })
    }
  }

  /** Real-world I/O for the prober. One place, so the race and any future
   *  diagnostic cannot drift into asking different questions. */
  private probeDeps(): CandidateProbeDeps {
    return { fetchImpl: (url, init) => fetch(url, init), now: () => Date.now() }
  }

  private runRace(
    urls: readonly string[],
    timeoutMs: number,
    onLate: (results: readonly CandidateProbeResult[]) => void,
  ): Promise<CandidateRaceOutcome> {
    const injected = this.config.raceCandidatesImpl
    if (injected) return injected(urls, timeoutMs, onLate)
    return raceCandidates(urls, timeoutMs, this.probeDeps(), onLate)
  }


  /**
   * Probe the hub (`localNetwork.getConnectionEndpoints`) for every URL it is
   * reachable on, hand them to the host for persistence + display, and fold
   * them into the candidate set. No-op (and no callback) when the probe yields
   * nothing — an older hub or a transient failure leaves the existing
   * candidates intact.
   *
   * Re-races ONLY when the candidate set actually changed. From the second
   * launch onwards the host seeds the race with the endpoints this probe
   * persisted last time, so the answer is usually identical to what we already
   * raced — and racing an unchanged list a second time can only re-elect the
   * same winner, at the cost of another full `Promise.any` pass.
   */
  private async discoverAndApply(preference: number): Promise<void> {
    if (!this.system) return
    const { port, scheme, explicitPort } = parsePortScheme(this.config.serverUrl)
    const askedAt = Date.now()
    const advertised = await withQueryDeadline(
      discoverEndpoints(this.system, port, scheme),
      'endpoint discovery',
      DISCOVERY_DEADLINE_MS,
    ).catch((error: unknown) => {
      traceDiscoveryUnanswered(isQueryDeadlineError(error), Date.now() - askedAt)
      return null
    })
    if (advertised === null || advertised.endpoints.length === 0 || !this.system) return
    // ── The port is the SERVER's fact ────────────────────────────────────────
    //
    // A hub on the D226 contract resolves its own listen port and reports it as
    // `localPort`, so its LAN URLs stand on their own and this filter is inert.
    // A hub older than that ECHOES the port we sent: when the configured URL
    // carried none we inferred 443 from `https:`, and a hub listening on 4443
    // handed back `https://192.0.2.10:443`. Measured on the operator's device:
    // `{"url":"https://192.0.2.10:443","ok":false,"ms":6,"error":"Could not
    // connect","channel":"lan"}`.
    //
    // Inventing a better guess here would make the client a SECOND authority on
    // the hub's listen port (D62), and a second authority that disagrees with
    // the first is worse than none. So against an echoing hub the client makes
    // no claim: candidates built on a port it invented are dropped, and the drop
    // is logged rather than raced, because losing a race reads as "the LAN was
    // tried" when the LAN was never asked.
    const trust: PortTrust = { explicitPort, declared: advertised.localPort }
    const { kept: vouched, dropped } = dropUnverifiedPortEndpoints(advertised.endpoints, trust)
    // On an `https:` page a plain-http LAN address is unusable, but the hub
    // serves the same address on its TLS listener too — swap it for that twin
    // rather than leave the tunnel as the only route (`secureLanTwin`).
    const endpoints = withSecureLanTwins(vouched, advertised.localPort, this.pageProtocol)
    const twinned = endpoints.filter((e) => !vouched.some((v) => v.baseUrl === e.baseUrl))
    if (twinned.length > 0) {
      traceCandidateProbe({
        trigger: 'secure-lan-twin',
        added: twinned.map((e) => e.baseUrl),
        declaredPort: advertised.localPort?.port ?? null,
        note: 'plain-http LAN addresses replaced by the hub TLS listener on an https page',
      })
    }
    if (dropped.length > 0) {
      traceCandidateProbe({
        trigger: 'inferred-port',
        dropped: dropped.map((e) => e.baseUrl),
        inferredPort: port,
        configuredUrl: this.config.serverUrl,
        note: 'the hub declared no listen port and echoes ours, so these are unverifiable',
      })
    } else if (advertised.localPort !== null) {
      // Say which port the LAN candidates are addressed to and who vouched for
      // it. Without this line a working LAN and a LAN nobody asked about read
      // identically in the log — which is exactly how this went unseen.
      traceCandidateProbe({
        trigger: 'declared-port',
        declaredPort: advertised.localPort.port,
        declaredPortSource: advertised.localPort.source,
        configuredUrl: this.config.serverUrl,
      })
    }
    if (endpoints.length === 0) return
    // Adopted BEFORE the re-race so the route this pass elects is named against
    // the freshest endpoint list rather than the previous one's.
    this.lastEndpoints = endpoints
    this.config.onEndpointsDiscovered?.(endpoints)
    this.lastAnnounced = advertised.endpoints
    const next = dropMixedContentUrls(
      endpointsToCandidates(endpoints, this.config.serverUrl),
      this.pageProtocol,
    )
    const unchanged =
      next.length === this.candidates.length && next.every((u, i) => u === this.candidates[i])
    this.candidates = next
    // The next pass races these under the new preference, and labels its own route.
    if (preference !== this.preferenceSeq) return
    if (unchanged) {
      traceRace('failed', { reason: 'candidates-unchanged', hadWinner: true, disposed: false })
      // Re-state the route against the freshly-named endpoints. `unchanged` is
      // the branch the operator's session took every time, and it used to end
      // the pass in silence — so the last thing the log said about the route
      // was a `race failed`, which reads as "no route at all".
      this.adoptRoute(this.system.serverUrl, 'unchanged')
      this.reportProfileAddress()
      return
    }
    await this.race('discovery')
    this.reportProfileAddress()
  }

  /**
   * Tell the host what the hub's announcement says about the saved profile's
   * own address. Called once the route pass settled, so the evidence (did the
   * configured URL answer, did another route win) is from the LAST race — the
   * connect-time one may have had only the dead URL to try.
   */
  private reportProfileAddress(): void {
    this.config.onProfileAddress?.(
      judgeProfileAddress({
        serverUrl: this.config.serverUrl,
        probe: this.serverUrlProbe,
        reachedElsewhere: this.raceReachedHub,
        announced: this.lastAnnounced,
      }),
    )
  }

  /**
   * The app is leaving: close the socket rather than hold it open for a reader
   * the OS is about to freeze.
   *
   * Measured on the hub, 2026-09-10: a phone that stopped reading and did not
   * close grew the server's outbound queue from 33 MB to 88 MB in an evening,
   * with 160 KB read back. The server now evicts such a client in ~40 s
   * (D444), which is the right outcome and the wrong author — see
   * `background-suspend.ts`.
   *
   * Never throws: a departure must not be able to fail.
   */
  suspendForBackground(): SuspendDecision {
    const system = this.system
    const decision = decideBackgroundSuspend({
      suspended: this.suspended,
      hasTransport: system !== null,
      hasSocket: system?.wsClient != null,
    })
    const heldMs = this.tracker.heldMs()
    if (decision !== 'suspend' || system === null) {
      traceBackgroundSuspend(decision, { state: this.prevState, heldMs })
      return decision
    }
    // Armed BEFORE the close: `close()` fires the WS `onClose` synchronously,
    // and that echo is exactly what must not reach the banner.
    this.suspended = true
    this.suspendedAtMs = this.config.now?.() ?? Date.now()
    // The honest state for "we are not connected and we intend to be again".
    // `disconnected` would be the truth about the socket and a lie about the
    // app, and it is the value the offline grace timer escalates from — a
    // timer that is frozen for the whole suspension and fires the instant the
    // operator is looking at the screen again.
    this.onStateChange?.('connecting')
    try {
      system.close()
    } catch (err) {
      traceBackgroundSuspend('close-failed', {
        heldMs,
        error: err instanceof Error ? err.message : String(err),
      })
      return decision
    }
    traceBackgroundSuspend(decision, { heldMs, route: this.route.url, state: this.prevState })
    return decision
  }

  /** True while the socket is closed because the app is in the background. */
  isSuspended(): boolean {
    return this.suspended
  }

  /**
   * The app came back. One entry point, because there is one question — "is
   * there a live socket, and if not, why not?" — and two answers: we closed it
   * (reopen it), or we did not (ask whether it survived).
   */
  async handleForeground(awayMs: number | null): Promise<ForegroundOutcome> {
    if (decideForegroundAction(this.suspended) === 'resume') {
      return this.resumeFromBackground(awayMs)
    }
    return this.verifyAfterResume(awayMs)
  }

  /**
   * Reopen what the departure closed.
   *
   * No probe: there is no socket to question. `reconnect()` emits `connecting`
   * synchronously and `connected` when the new one opens — which re-arms the
   * event subscriptions, re-enables every socket-gated query, and hands the
   * reconcile the recovery it is owed (`data/resume-reconcile.ts`). The
   * re-race rides along on that `connected`, which is wanted: the network the
   * app went to sleep on is often not the one it wakes up on.
   */
  private resumeFromBackground(awayMs: number | null): BackgroundResumeOutcome {
    const nowMs = this.config.now?.() ?? Date.now()
    const backgroundMs = this.suspendedAtMs === null ? null : nowMs - this.suspendedAtMs
    // Cleared FIRST: the `connecting` that `reconnect()` emits must reach the
    // UI, or the app comes back showing the state it had before it left.
    this.suspended = false
    this.suspendedAtMs = null
    const system = this.system
    if (!system) {
      traceBackgroundResume('no-transport', { awayMs, backgroundMs })
      return 'no-transport'
    }
    try {
      system.reconnect()
    } catch (err) {
      traceBackgroundResume('resume-failed', {
        awayMs,
        backgroundMs,
        error: err instanceof Error ? err.message : String(err),
      })
      return 'resume-failed'
    }
    traceBackgroundResume('resumed', { awayMs, backgroundMs, route: this.route.url })
    // The address the app left on may not answer where it woke up.
    this.watchStall('foreground', true)
    return 'resumed'
  }

  /**
   * The app came back to the foreground: confirm the socket survived, and
   * rebuild it when it did not.
   *
   * A suspended app cannot observe its WebSocket dying — see `resume-probe.ts`
   * for the whole of why, and for why this is a PROBE and not a blind redial.
   * One bounded `auth.me` answers the question in milliseconds where the
   * keep-alive takes up to ~16 s, and every branch is traced, including the
   * ones that do nothing.
   *
   * Never throws: a resume must not be able to fail.
   */
  async verifyAfterResume(awayMs: number | null): Promise<ResumeProbeOutcome> {
    const decision = decideResumeProbe({ awayMs, state: this.prevState })
    if (decision !== 'probe') {
      traceResumeProbe(decision, { awayMs, state: this.prevState })
      return decision
    }
    const system = this.system
    if (!system) {
      traceResumeProbe('no-transport', { awayMs })
      return 'no-transport'
    }
    const startedAt = Date.now()
    try {
      await withQueryDeadline(
        system.trpcClient.auth.me.query(),
        'auth.me (resume probe)',
        RESUME_PROBE_DEADLINE_MS,
      )
      traceResumeProbe('healthy', { awayMs, ms: Date.now() - startedAt })
      return 'healthy'
    } catch (err) {
      // An expired token is not a dead socket. Rebuilding the transport for it
      // would dial, authenticate, be refused again, and hide the one answer the
      // operator can act on behind a reconnect loop.
      if (isUnauthorizedError(err)) {
        traceResumeProbe('unauthorized', { awayMs, ms: Date.now() - startedAt })
        this.onUnauthorized?.()
        return 'unauthorized'
      }
      // Disposed underneath us (the effect tore down, a server switch landed):
      // whatever this probe learned is about a transport nobody is using.
      if (this.system !== system) {
        traceResumeProbe('no-transport', { awayMs, disposed: true })
        return 'no-transport'
      }
      traceResumeProbe('rebuilt', {
        awayMs,
        ms: Date.now() - startedAt,
        error: err instanceof Error ? err.message : String(err),
      })
      // `reconnect()` emits `connecting` synchronously and `connected` when the
      // new socket opens — which is what re-arms the event subscriptions, flips
      // every socket-gated query back on, and hands the reconcile the recovery
      // it is owed. Nothing else needs to be told.
      try {
        system.reconnect()
      } catch (rebuildErr) {
        traceResumeProbe('rebuild-failed', {
          awayMs,
          error: rebuildErr instanceof Error ? rebuildErr.message : String(rebuildErr),
        })
        return 'rebuild-failed'
      }
      this.watchStall('foreground', true)
      return 'rebuilt'
    }
  }

  /** The operator's Retry on the hub-connection overlay: rebuild the socket
   *  now instead of waiting for the transport's own backoff. `reconnect()`
   *  emits `connecting`, then `connected` when the new socket opens. A rebuild
   *  that throws is reported as `disconnected` — the overlay keeps saying
   *  offline, which is the truth. Never throws. */
  retryNow(): void {
    const system = this.system
    if (system === null) return
    try {
      this.rebuild(system)
    } catch {
      this.onStateChange?.('disconnected')
    }
    // The person asked: the wait starts over from its shortest.
    this.watchStall('retry', true)
  }

  /**
   * The platform reported another network. One more reason to ask the known
   * addresses soon, and only that: a socket that is up is left alone, and the
   * pass is the same one every other trigger runs.
   */
  handleNetworkChange(): void {
    if (this.prevState === 'connected') return
    this.watchStall('network', true)
  }

  /**
   * Count towards a pass over the known addresses, for a socket that is down.
   * `restart` = a new reason to ask soon (the return, Retry, another network):
   * the pause starts over. Without it an armed wait is left as it is, so the
   * transport's own retries never bring a pass forward or push it back.
   */
  private watchStall(trigger: ReconnectTrigger, restart: boolean): void {
    if (this.system === null) return
    this.quietSinceMs ??= this.nowMs()
    if (!restart && (this.stallTimer !== null || this.stallPassRunning)) return
    if (restart) {
      this.stallAttempt = 0
      this.stallTrigger = trigger
    } else if (this.stallAttempt === 0) {
      this.stallTrigger = trigger
    }
    if (this.stallTimer !== null) clearTimeout(this.stallTimer)
    const delayMs = trigger === 'network' ? NETWORK_CHANGE_MS : stallDelayMs(this.stallAttempt)
    this.stallTimer = setTimeout(() => {
      this.stallTimer = null
      void this.runStallPass()
    }, delayMs)
  }

  /** Read at the moment of asking: the state moves while a pass is awaited. */
  private socketIsUp(): boolean {
    return this.prevState === 'connected'
  }

  private stopStallWatch(): void {
    if (this.stallTimer !== null) clearTimeout(this.stallTimer)
    this.stallTimer = null
    this.stallAttempt = 0
    this.stallPassEnded = false
    this.stallOwesRecovery = false
    this.quietSinceMs = null
    this.rebuilds = 0
  }

  /**
   * The socket stayed down for the whole wait: one pass over the known
   * addresses, through `optimiseRoute` like every other — the preferred address
   * first, the same `preferenceSeq` and `moveTo`. A Retry's pass asks every
   * known address; one the app starts on its own asks fewer (`mayAskUnprompted`).
   * Then the next wait, longer, while the app is in front and not connected.
   */
  private async runStallPass(): Promise<void> {
    const system = this.system
    // The pass in progress arms the next wait when it ends.
    if (system === null || this.stallPassRunning) return
    // Nobody is looking, or the socket came back: nothing to ask, nothing to re-arm.
    if (this.suspended || this.socketIsUp()) return
    const trigger = this.stallAttempt === 0 ? this.stallTrigger : 'backoff'
    this.stallAttempt += 1
    const attempt = this.stallAttempt
    const from = normaliseBaseUrl(system.serverUrl)
    const startedAt = Date.now()
    // "offline" is hidden by the first pass after a drop and by a Retry's. A
    // later pass of the app's own leaves it on the screen: it would blink at
    // every pause otherwise.
    const hides = trigger === 'retry' || !this.stallPassEnded
    this.stallPassRunning = true
    this.stallOwesRecovery = true
    this.stallHidesOffline = hides
    this.stallRaceAnswered = false
    // Withdraws an "offline" that is pending or shown: the answer is being looked for.
    if (hides) this.onStateChange?.('connecting')
    try {
      await this.optimiseRoute(trigger === 'retry' ? 'retry' : 'stalled')
    } finally {
      this.stallPassRunning = false
      this.stallHidesOffline = false
      this.stallPassEnded = true
    }
    const outcome = this.stallOutcome(system, from)
    traceReconnectPass({ trigger, outcome, ms: Date.now() - startedAt, attempt })
    if (this.system !== system || this.socketIsUp()) return
    // Found nothing: say what the socket says, and let the banner's own grace run.
    if (hides && this.prevState === 'disconnected' && !this.suspended) this.onStateChange?.('disconnected')
    if (this.stallTimer === null) this.watchStall('backoff', false)
  }

  private stallOutcome(system: System, from: string): ReconnectOutcome {
    if (this.system !== system) return 'disposed'
    if (this.suspended) return 'held'
    if (normaliseBaseUrl(system.serverUrl) !== from) return 'moved'
    return this.stallRaceAnswered ? 'same-address' : 'no-answer'
  }

  /** Manual re-probe (the Settings "re-probe" action): re-fetch the hub's
   *  endpoints and adopt the fastest. Safe to call anytime the system is up. */
  async reprobe(): Promise<void> {
    await this.optimiseRoute('reprobe')
  }

  getSystem(): System | null {
    return this.system
  }

  /**
   * A client that asks over plain HTTP, on the route in use. Every request states the language of the app at that moment,
   * which the socket cannot (`hub-language.ts`). The caller closes it. `null` before `connect()`.
   */
  requestClient(): HubRequestClient | null {
    if (this.system === null) return null
    const { serverUrl } = this.system
    const token = this.config.getLiveToken?.() ?? this.config.token
    const http = createSystem({ serverUrl, ...(token === undefined ? {} : { token }), useWebSocket: false, getLanguage: hubLanguage })
    return { trpcClient: http.trpcClient, close: () => http.close() }
  }

  /**
   * The slice of the live System a session renewal drives, with `reconnect()`
   * owned by this controller. A renewal rebuilds the socket so it
   * authenticates with the new token; that is a change WE asked for, exactly
   * like a route switch, so its `connecting` → `connected` echo must not be
   * taken for a recovery. Taken for one, every renewal (twice on a cold start
   * with an expired token) ran a fresh route race and endpoint probe, and each
   * could switch the transport again: the app blinked through
   * connecting/connected repeatedly while it opened.
   */
  getRenewableSystem(): RenewableSystem | null {
    const system = this.system
    if (system === null) return null
    return {
      serverUrl: system.serverUrl,
      trpcClient: system.trpcClient,
      setToken: (token) => system.setToken(token),
      isSocketTokenStale: () => system.isSocketTokenStale(),
      reconnect: () => {
        if (this.system !== system) return
        this.selfSwitchPending = true
        system.reconnect()
      },
    }
  }

  /**
   * The CONFIGURED hub URL — the stable identity of the hub the operator added.
   *
   * Not the same thing as `getSystem()?.serverUrl`, which is the ROUTE and
   * moves with the endpoint race (public URL on mobile data, LAN IP at home).
   * Anything that identifies the hub — a persisted per-hub cache key, a
   * settings row — must key on this one, or it silently keys on the network
   * the user happened to be on. It is also available BEFORE `connect()`, which
   * `getSystem()` is not.
   */
  get configuredServerUrl(): string {
    return this.config.serverUrl
  }

  /** Current live candidate set (for diagnostics / Settings display). */
  getCandidates(): readonly string[] {
    return this.candidates
  }

  /**
   * The route in use and why — for the Settings row and for anything that needs
   * to reason about the channel. Always defined; see `route`.
   */
  getRoute(): RouteDescription {
    return this.route
  }

  getPinnedRouteUrl(): string | null {
    return this.pinnedRouteUrl
  }

  /** Why the preferred route did not answer the last pass, `null` when it did or there is none. */
  getPreferredRouteFailure(): PreferredRouteFailure | null {
    const { unanswered } = this
    return unanswered !== null && unanswered.url === this.pinnedRouteUrl ? unanswered.kind : null
  }

  /**
   * Probe every known base URL (advertised LAN, pin, configured hub) on
   * `/health`, one at a time, and write a Settings-readable line for each.
   * Independent of the preferred route: a pass stops at it when it answers,
   * and so cannot tell IPv4 from IPv6 from the tunnel.
   */
  async diagnoseRoutes(context: Record<string, unknown> = {}): Promise<readonly CandidateProbeResult[]> {
    const urls: string[] = []
    const add = (value: string | null | undefined): void => {
      if (!value || isMixedContentUrl(value, this.pageProtocol)) return
      const normalised = value.replace(/\/+$/, '')
      if (!urls.includes(normalised)) urls.push(normalised)
    }
    for (const endpoint of this.lastEndpoints) add(endpoint.baseUrl)
    for (const candidate of this.candidates) add(candidate)
    add(this.pinnedRouteUrl)
    add(this.route.url)
    add(this.config.serverUrl)
    traceRace('start', { candidates: urls.length, reason: 'diagnose', ...context, urls, pin: this.pinnedRouteUrl })
    const results = await probeCandidates(urls, RACE_TIMEOUT_MS, this.probeDeps())
    for (const r of results) {
      traceCandidateResult(r, { trigger: 'diagnose', pinned: this.pinnedRouteUrl })
    }
    const ok = results.filter((r) => r.ok).length
    traceRace(ok === 0 ? 'failed' : 'won', {
      reason: 'diagnose',
      ok,
      fail: results.length - ok,
      total: results.length,
    })
    return results
  }

  /**
   * Prefer one advertised (or configured) base URL, or `null` to return to the
   * automatic LAN-vs-tunnel race. Runs a route pass for the new choice, after
   * the one in progress when there is one.
   *
   * A pin this page cannot use is REFUSED and says why. It used to return
   * silently, and Settings — which re-reads the pin every 2 s — showed the
   * operator's choice flipping back to automatic with no reason given
   * (operator report 2026-10-07: a plain-http LAN address picked on the
   * hosted PWA).
   */
  async setPinnedRouteUrl(url: string | null): Promise<PinRouteOutcome> {
    const next = url === null || url === '' ? null : normaliseBaseUrl(url)
    if (next !== null && isMixedContentUrl(next, this.pageProtocol)) {
      traceRace('failed', { reason: 'pin-refused', pinned: next, refusal: 'mixed-content' })
      return { kind: 'refused', reason: 'mixed-content' }
    }
    if (
      next !== null &&
      isIpv6Url(next) &&
      !this.candidates.includes(next) &&
      !this.lastEndpoints.some((e) => e.baseUrl === next)
    ) {
      traceRace('failed', { reason: 'pin-refused', pinned: next, refusal: 'unknown-ipv6' })
      return { kind: 'refused', reason: 'unknown-ipv6' }
    }
    if (next === this.pinnedRouteUrl) return { kind: 'applied' }
    this.pinnedRouteUrl = next
    this.preferenceSeq += 1
    this.unanswered = null
    traceRace('start', { reason: 'pin', pinned: next, candidates: next === null ? this.candidates.length : 1 })
    await this.optimiseRoute(next === null ? 'reprobe' : 'pin')
    return { kind: 'applied' }
  }

  /**
   * The hub closes the socket of a revoked session with `session-ended`
   * (4401). The SDK reports a bare `disconnected` and the client would redial
   * with the dead token, so the close is read off the socket's own connection
   * state and handed to the same renewal path as an `UNAUTHORIZED` answer.
   * Re-attached whenever the socket object changes.
   */
  private watchSocketForSessionEnd(): void {
    const client = this.system?.wsClient ?? null
    if (client === null) return
    if (this.socketWatch?.client === client) return
    this.socketWatch?.stop()
    this.socketWatch = {
      client,
      stop: watchSessionEndedClose(client, () => this.onUnauthorized?.()),
    }
  }

  dispose(): void {
    this.socketWatch?.stop()
    this.socketWatch = null
    this.system?.close()
    this.system = null
    this.stopStallWatch()
    // A disposed controller is not a backgrounded one. Leaving the flag set
    // would hand the next foreground a `resumed` for a transport that no
    // longer exists.
    this.suspended = false
    this.suspendedAtMs = null
  }
}
