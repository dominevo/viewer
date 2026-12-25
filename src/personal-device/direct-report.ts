// i18n-ok-file: diagnostic messages for the log, never shown
/**
 * A position report as its own HTTPS request (planning#1317).
 *
 * With the app closed there is no connection to ride on: its socket is closed on purpose, and a process the OS starts
 * for a position has none yet. So the report goes out by itself, to whichever address of the hub answers, inside the
 * few seconds the OS gives a wake. One {@link DirectHub} is one such stretch of work: its clock starts with the wake,
 * and looking for an address and a session starts at once, while the position is still being read.
 *
 * What protects the session token:
 *  - https only, with the platform's own certificate check. A hub known only by http is not reported to from here;
 *  - an address gets it only after it answered as a Dominevo hub, under the name its certificate proves;
 *  - no redirect is followed (the `fetchFn` of `direct-hub.ts`): neither the token nor a position moves on;
 *  - no log line has it, nor an address or a position.
 *
 * What does not reach the hub from here can be handed to iOS (`hand-over.ts`): `mayHandOver` says of which report that
 * is true, `uploadTarget` where to.
 *
 * What is checked for an upload, and what is not:
 *  - it goes to an address that answered as a Dominevo hub in this stretch, or else to a public name of the hub that
 *    did so before, exactly that address (`proven-address.ts`). Any other one gets nothing;
 *  - "answered as a hub" is the public identity of a hub, asked without following a redirect. It does not say WHICH
 *    hub it is. That, and who has the name by the time iOS sends, rests on the certificate alone;
 *  - iOS follows a redirect of the upload itself without asking. The token stays behind, but a 307 or 308, from the
 *    hub or from a proxy or tunnel in front of it, repeats the positions and the installation id to where it points.
 *
 * Every report answers in the vocabulary of `hub-calls.ts`, so the reporter treats it like one over the socket.
 */
import type { BackgroundRenewal, BackgroundRenewer } from '../auth/background-renewal.js'
import { postTrpcMutation, type FetchLike, type WireOutcome } from '../auth/hub-auth-wire.js'
import { decodeJwtExpMs, isJwtExpired } from '../auth/session-token.js'
import type { DiscoveredEndpoint } from '../connection/endpoint-discovery.js'
import { probeIdentity, SERVER_REACH_TIMEOUT_MS } from '../connection/server-reachability.js'
import { isNotMine, type ReportFailureReason, type ReportInput, type ReportPort, type ReportResult } from './hub-calls.js'
import type { ProvenAddresses } from './proven-address.js'

/** iOS suspends the app about 10 s after a position woke it. */
export const STRETCH_MS = 8_000
/** The same while iOS lets the app run for longer (`wake-work.ts`): room for a fix, a renewal and the report. */
export const HELD_STRETCH_MS = 22_000
/** Less than this left: a report does not start in this stretch any more. */
const MIN_REPORT_MS = 2_000
const POST_LIMIT_MS = 5_000
/** All the addresses together. */
const POSTS_LIMIT_MS = 8_000
/** A renewal the OS cuts off may cost the rotated token, and with it the session: it starts only with time to end. */
const MIN_RENEWAL_MS = 4_000
/**
 * A renewal that failed may have rotated the token at the hub, its answer lost. The hub takes the old one once more for
 * 30 s, then ends the session: asking again within them is the rescue. Counted from before the first one left, with
 * time to arrive. Once only: the hub knows no more than the last token but one.
 */
const REPEAT_WITHIN_MS = 25_000
/** A token this close to its end is renewed first: the hub judges it by its own clock. */
const TOKEN_SKEW_MS = 60_000
/** iOS keeps the token of an upload until it ends: never longer than this, nor than the token is good for. */
const UPLOAD_MAX_MS = 2 * 60 * 60_000
/** A token with less left is renewed before it goes with an upload, which may have to wait for a network. */
const UPLOAD_RENEW_UNDER_MS = 30 * 60_000

export interface HubAddress {
  readonly url: string
  readonly kind: DiscoveredEndpoint['kind'] | 'saved'
}

/** The https addresses this hub is known by; the ones reachable from anywhere first. */
export function httpsAddresses(endpoints: readonly DiscoveredEndpoint[], serverUrl: string): readonly HubAddress[] {
  const known: readonly HubAddress[] = endpoints.filter((e) => e.kind !== 'loopback').map((e) => ({ url: e.baseUrl, kind: e.kind }))
  const ordered: readonly HubAddress[] = [...known.filter((a) => a.kind === 'public'), { url: serverUrl, kind: 'saved' }, ...known.filter((a) => a.kind !== 'public')]
  const seen = new Set<string>()
  return ordered.filter(({ url }) => {
    if (!/^https:\/\//i.test(url) || seen.has(url)) return false
    seen.add(url)
    return true
  })
}

export interface DirectReportDeps {
  readonly now: () => number
  /** The https addresses of a saved hub; none = it cannot be reported to from here. */
  readonly addresses: (serverId: string) => Promise<readonly HubAddress[]>
  /** The stored access token; null when there is none or it cannot be read now. */
  readonly token: (serverId: string) => Promise<string | null>
  readonly renew: BackgroundRenewer
  /** Must refuse redirects. */
  readonly fetchFn: FetchLike
  readonly proven: ProvenAddresses
  readonly log: (attempt: DirectAttempt) => void
}

/** How one background report went, for the log: which case it was, and nothing about where or who. */
export interface DirectAttempt {
  readonly outcome: 'accepted' | 'not-accepted' | 'failed' | 'no-address' | 'no-session' | 'no-time' | 'stopped'
  readonly reason?: string
  /** The kind of the last address the report was sent to. */
  readonly route?: HubAddress['kind']
  readonly addresses: number
  readonly sends: number
  readonly renewal: 'not-needed' | 'renewed' | 'refused' | 'not-now' | 'failed' | 'no-time' | 'next-wake'
  /** Since the wake. */
  readonly ms: number
}

/**
 * `noAddress`: no address answered as the hub, so nothing at all was sent. Another way may still reach it.
 * `mayHandOver`: the hub itself did not answer the report, so the same one may be tried again later by iOS.
 */
export type DirectResult = ReportResult & { readonly noAddress?: true; readonly mayHandOver?: true }

/** Where an upload goes, and the session it goes with. */
export interface UploadTarget {
  readonly url: string
  readonly token: string
  /** How long iOS may try. */
  readonly seconds: number
}

export interface DirectHub extends ReportPort {
  report(input: ReportInput): Promise<DirectResult>
  /** There is still time for a report, and nobody stopped it. */
  usable(): boolean
  /** The person left this hub since this stretch began. */
  stopped(): boolean
  /** One of the addresses answers as the hub now. */
  reachable(): Promise<boolean>
  /** For an upload: the best address that answered, else a public one that did before. null = none, or no session good enough. */
  uploadTarget(): Promise<UploadTarget | null>
}

export interface StretchOptions {
  /**
   * Not the seconds of a wake but some after them, which the OS may end at any moment: no renewal begins here, only
   * one that failed is asked for once more.
   */
  readonly followUp?: boolean
  /** iOS lets the app run for longer: {@link HELD_STRETCH_MS} instead of {@link STRETCH_MS}. */
  readonly held?: boolean
  /** The time is over whatever was planned: what is under way ends as if its limit had come. */
  readonly over?: AbortSignal
}

export interface DirectReports {
  /** Begin a stretch of work that started at `startedAt`; null when this hub has no https address. */
  open(serverId: string, startedAt: number, options?: StretchOptions): Promise<DirectHub | null>
  /** How often this hub was left; another number = somebody left meanwhile. */
  stops(serverId: string): number
  /** The person leaves this hub: what is under way ends now, and its answer is not heard. */
  stop(serverId: string): void
}

/** The addresses that proved to be a hub, in the order they answered. */
interface Verified {
  /** The `index`-th of them; null once no more can come. */
  at(index: number): Promise<HubAddress | null>
  /** One of them answered by now. */
  any(): boolean
  /** Whether this one did. */
  has(address: HubAddress): boolean
}

function verify(addresses: readonly HubAddress[], fetchFn: FetchLike, onFound: (address: HubAddress) => void): Verified {
  const found: HubAddress[] = []
  let pending = addresses.length
  let waiting: (() => void)[] = []
  const news = (): void => {
    const woken = waiting
    waiting = []
    for (const wake of woken) wake()
  }
  for (const address of addresses) {
    void probeIdentity(address.url, SERVER_REACH_TIMEOUT_MS, { fetchImpl: fetchFn }).then((identity) => {
      if (identity !== null) {
        found.push(address)
        onFound(address)
      }
      pending -= 1
      news()
    })
  }
  return {
    async at(index) {
      while (found.length <= index && pending > 0) await new Promise<void>((resolve) => waiting.push(resolve))
      return found[index] ?? null
    },
    any: () => found.length > 0,
    has: (address) => found.includes(address),
  }
}

type Session = { readonly token: string } | { readonly token: null; readonly why: 'none' | 'refused' | 'not-now' | 'failed' | 'no-address' | 'no-time' | 'next-wake' }

/** `next`: this address did not bring the report to the hub, another one may. */
type Judged = { readonly result: ReportResult; readonly next: boolean }

const failed = (reason: ReportFailureReason, message: string, next = false): Judged => ({ result: { ok: false, reason, message }, next })

/**
 * The same verdicts as over the socket. `invalid` can cost a position (`envelope-proof.ts`), so it takes the hub's own
 * words: a 400 from something in between is no answer.
 */
export function judge(outcome: WireOutcome): Judged {
  switch (outcome.status) {
    case 'ok': {
      const accepted: unknown = typeof outcome.data === 'object' && outcome.data !== null ? Reflect.get(outcome.data, 'accepted') : undefined
      if (accepted === true) return { result: { ok: true, value: { accepted: true } }, next: false }
      if (accepted !== false) return failed('rejected', 'the hub answered something unexpected')
      const reason: unknown = Reflect.get(Object(outcome.data), 'reason')
      return { result: { ok: true, value: { accepted: false, reason: typeof reason === 'string' ? reason : 'unspecified' } }, next: false }
    }
    case 'unauthorized':
      return failed('unauthorized', 'HTTP 401')
    case 'forbidden':
      return failed(isNotMine(outcome.domainCode) ? 'not-mine' : 'unauthorized', 'HTTP 403')
    case 'missing':
      return failed('unsupported', 'HTTP 404', true)
    case 'error': {
      if (isNotMine(outcome.domainCode)) return failed('not-mine', outcome.message)
      if (outcome.trpcCode === 'BAD_REQUEST') return failed('invalid', outcome.message)
      // Without the hub's envelope it was a proxy, a tunnel or a sign-in page that answered.
      return outcome.trpcCode === undefined ? failed('unreachable', outcome.message, true) : failed('rejected', outcome.message)
    }
  }
}

/** Nothing the hub itself said about the report: no route, no time, a gateway or a sign-in page, a hub in trouble. */
function unheard(outcome: WireOutcome): boolean {
  if (outcome.status === 'missing') return true
  if (outcome.status === 'forbidden') return !isNotMine(outcome.domainCode)
  if (outcome.status !== 'error') return false
  if (outcome.trpcCode === undefined) return true
  return (outcome.httpStatus ?? 0) >= 500 && (outcome.domainCode ?? null) === null
}

export function createDirectReports(deps: DirectReportDeps): DirectReports {
  interface Stretch {
    readonly until: number
    readonly control: AbortController
  }
  const open = new Map<string, Set<Stretch>>()
  /** How often each hub was left. */
  const stops = new Map<string, number>()
  const stopsOf = (serverId: string): number => stops.get(serverId) ?? 0
  /** Per hub, the renewal that was sent and brought no answer; `token` = the one it was for. */
  const unanswered = new Map<string, { readonly token: string; readonly sentAt: number; readonly repeated: boolean }>()

  /** Renew, noting what is not answered: also while it is still under way, when this process may lose sight of it. */
  async function renewOnce(serverId: string, currentToken: string, address: HubAddress, repeated: boolean): Promise<BackgroundRenewal> {
    const before = unanswered.get(serverId)
    const sentAt = repeated && before?.token === currentToken ? before.sentAt : deps.now()
    unanswered.set(serverId, { token: currentToken, sentAt, repeated })
    const outcome = await deps.renew(serverId, { serverUrl: address.url, currentToken, fetchFn: deps.fetchFn })
    if (outcome.status !== 'failed' && unanswered.get(serverId)?.token === currentToken) unanswered.delete(serverId)
    return outcome
  }

  function mayRepeat(serverId: string, currentToken: string): boolean {
    const last = unanswered.get(serverId)
    return last !== undefined && last.token === currentToken && !last.repeated && deps.now() - last.sentAt <= REPEAT_WITHIN_MS
  }

  function track(serverId: string, stretch: Stretch): void {
    const live = [...(open.get(serverId) ?? [])].filter((other) => other.until > deps.now())
    open.set(serverId, new Set([...live, stretch]))
  }

  function hubFor(serverId: string, startedAt: number, addresses: readonly HubAddress[], options: StretchOptions, stopsBefore: number): DirectHub {
    const followUp = options.followUp === true
    const until = startedAt + (options.held === true ? HELD_STRETCH_MS : STRETCH_MS)
    const control = new AbortController()
    const { signal } = control
    const stopped = (): boolean => stopsOf(serverId) !== stopsBefore
    let late = false
    const runOut = (): void => {
      if (signal.aborted) return
      late = true
      control.abort()
    }
    if (stopped()) control.abort()
    else track(serverId, { until, control })
    const left = (): number => until - deps.now()
    const verified = verify(signal.aborted ? [] : addresses, deps.fetchFn, ({ kind, url }) => {
      // Not noted: the next stretch in which it answers does it.
      if (kind === 'public') void deps.proven.note(serverId, url, () => !stopped()).catch(() => undefined)
    })
    let renewal: DirectAttempt['renewal'] = 'not-needed'
    /** The session as far as it is known; null while it is not, or not good. */
    let current: string | null = null

    async function renewed(currentToken: string, address: HubAddress): Promise<Session> {
      const repeat = followUp && mayRepeat(serverId, currentToken)
      if (followUp && !repeat) {
        renewal = 'next-wake'
        return { token: null, why: 'next-wake' }
      }
      if (left() < MIN_RENEWAL_MS) {
        renewal = 'no-time'
        return { token: null, why: 'no-time' }
      }
      // Only this report stops waiting for it, at the limit of the stretch. The renewer goes on, and keeps the new
      // session also when it arrives after its own limit; what loses it is the end of the process.
      let outcome = await renewOnce(serverId, currentToken, address, repeat)
      if (outcome.status === 'failed' && !signal.aborted && left() >= MIN_RENEWAL_MS && mayRepeat(serverId, currentToken)) {
        outcome = await renewOnce(serverId, currentToken, address, true)
      }
      renewal = outcome.status
      if (outcome.status === 'renewed') current = outcome.token
      return outcome.status === 'renewed' ? { token: outcome.token } : { token: null, why: outcome.status }
    }

    async function findSession(): Promise<Session> {
      const stored = await deps.token(serverId)
      if (stored === null) return { token: null, why: 'none' }
      if (!isJwtExpired(stored, deps.now(), TOKEN_SKEW_MS)) {
        current = stored
        return { token: stored }
      }
      const address = await verified.at(0)
      if (address === null) return { token: null, why: 'no-address' }
      return signal.aborted ? { token: null, why: 'not-now' } : renewed(stored, address)
    }
    const session: Promise<Session> = findSession().catch((): Session => ({ token: null, why: 'none' }))

    let sends = 0
    let postsUntil: number | null = null
    let route: HubAddress['kind'] | undefined
    async function post(address: HubAddress, token: string, input: ReportInput): Promise<WireOutcome> {
      if (signal.aborted) return { status: 'error', message: 'stopped' }
      postsUntil ??= deps.now() + POSTS_LIMIT_MS
      const timeoutMs = Math.min(POST_LIMIT_MS, left(), postsUntil - deps.now())
      if (timeoutMs <= 0) return { status: 'error', message: 'no time left' }
      sends += 1
      route = address.kind
      return postTrpcMutation({ baseUrl: address.url, procedure: 'personalDeviceApp.report', input, bearer: token, fetchFn: deps.fetchFn, timeoutMs, signal })
    }

    const nowhere = (): { readonly result: DirectResult; readonly outcome: 'no-address' } => ({
      result: { ...failed('unreachable', 'no address answered as the hub').result, noAddress: true, mayHandOver: true },
      outcome: 'no-address',
    })

    async function send(input: ReportInput): Promise<{ readonly result: DirectResult; readonly outcome?: DirectAttempt['outcome'] }> {
      const found = await session
      if (found.token === null) {
        if (found.why === 'no-address') return nowhere()
        // The hub did not refuse the report: a renewal that did not come through may the next time.
        const passing = found.why === 'failed' || found.why === 'no-time' || found.why === 'next-wake'
        return { result: failed(passing ? 'unreachable' : 'unauthorized', `no session: ${found.why}`).result, outcome: 'no-session' }
      }
      let { token } = found
      let last: DirectResult | null = null
      for (let index = 0; ; index += 1) {
        const address = await verified.at(index)
        if (address === null) break
        let answer = await post(address, token, input)
        // Refused although its time is not over: renewed once, then sent once more.
        if (answer.status === 'unauthorized' && renewal === 'not-needed' && !signal.aborted) {
          const next = await renewed(token, address)
          if (next.token !== null) {
            token = next.token
            answer = await post(address, token, input)
          }
        }
        const judged = judge(answer)
        last = unheard(answer) ? { ...judged.result, mayHandOver: true } : judged.result
        if (!judged.next || signal.aborted) return { result: last }
      }
      return last === null ? nowhere() : { result: last }
    }

    function note(result: ReportResult, outcome?: DirectAttempt['outcome']): void {
      const judged = !result.ok ? 'failed' : result.value.accepted ? 'accepted' : 'not-accepted'
      const reason = !result.ok ? result.reason : result.value.accepted ? undefined : result.value.reason
      deps.log({
        outcome: outcome ?? judged,
        ...(reason === undefined ? {} : { reason }),
        ...(route === undefined ? {} : { route }),
        addresses: addresses.length,
        sends,
        renewal,
        ms: deps.now() - startedAt,
      })
    }

    options.over?.addEventListener('abort', runOut)
    if (options.over?.aborted === true) runOut()

    /** A public name that answered as a hub before. A phone that cannot say has none. */
    async function provenBefore(): Promise<HubAddress | undefined> {
      for (const address of addresses) {
        if (address.kind === 'public' && (await deps.proven.has(serverId, address.url).catch(() => false))) return address
      }
      return undefined
    }

    async function uploadTarget(): Promise<UploadTarget | null> {
      const proven = addresses.find((address) => verified.has(address))
      const address = proven ?? (await provenBefore())
      if (address === undefined || current === null || stopped()) return null
      let token = current
      if (proven !== undefined && renewal === 'not-needed' && !signal.aborted && isJwtExpired(token, deps.now(), UPLOAD_RENEW_UNDER_MS)) {
        const next = await renewed(token, proven)
        // Not renewed: the one it has is still good for a while.
        if (next.token !== null) token = next.token
      }
      const ends = decodeJwtExpMs(token)
      const ms = Math.min(UPLOAD_MAX_MS, ends === null ? UPLOAD_MAX_MS : ends - deps.now())
      return ms < TOKEN_SKEW_MS || stopped() ? null : { url: address.url, token, seconds: Math.floor(ms / 1000) }
    }

    return {
      uploadTarget,
      reachable: async () => (await verified.at(0)) !== null && !signal.aborted,
      usable: () => !signal.aborted && left() >= MIN_REPORT_MS,
      stopped,
      async report(input) {
        let onStop: () => void = () => undefined
        const ended = new Promise<DirectResult>((resolve) => {
          onStop = () => {
            const { result } = failed('unreachable', late ? 'no time left' : 'stopped')
            resolve(late ? { ...result, mayHandOver: true } : result)
          }
          if (signal.aborted) onStop()
          else signal.addEventListener('abort', onStop)
        })
        const timer = setTimeout(runOut, Math.max(0, left()))
        try {
          const done = await Promise.race([send(input), ended.then((result) => (late && !verified.any() ? nowhere() : { result, outcome: late ? ('no-time' as const) : ('stopped' as const) }))])
          note(done.result, done.outcome)
          return done.result
        } finally {
          clearTimeout(timer)
          signal.removeEventListener('abort', onStop)
        }
      },
    }
  }

  return {
    async open(serverId, startedAt, options) {
      const stopsBefore = stopsOf(serverId)
      const addresses = await deps.addresses(serverId)
      const publicUrls = addresses.filter(({ kind }) => kind === 'public').map(({ url }) => url)
      // Fails only with the phone's storage; an address the hub no longer has is not asked for either way.
      void deps.proven.keepOnly(serverId, publicUrls).catch(() => undefined)
      return addresses.length === 0 ? null : hubFor(serverId, startedAt, addresses, options ?? {}, stopsBefore)
    },
    stops: stopsOf,
    stop(serverId) {
      stops.set(serverId, stopsOf(serverId) + 1)
      unanswered.delete(serverId)
      for (const { control } of open.get(serverId) ?? []) control.abort()
      open.delete(serverId)
    },
  }
}
