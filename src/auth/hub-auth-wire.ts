// i18n-ok-file: transport and diagnostic messages, logged and reported to the hub; a screen shows its own translated copy
/**
 * Minimal raw-fetch client for the hub's auth mutations that run OUTSIDE the
 * live connection: the public ones (`auth.exchangeSession`,
 * `auth.redeemHandoffCode`, `auth.refreshSession`) and the bearer-authenticated
 * `auth.logout`.
 *
 * Deliberately NOT the SDK: the exchange must send the browser's httpOnly
 * session cookie (`credentials: 'include'`) plus a custom CSRF header — neither
 * is configurable on the SDK's tRPC links — and the handoff redeem, the
 * session refresh and a sign-out run when no System exists (cold start, a
 * server that is not the active one). The wire format below (single-call tRPC
 * v11 + superjson envelope) is pinned by a server-side HTTP contract test
 * (`auth-router-exchange-session.spec.ts`).
 */
import { z } from 'zod'

/** Superjson envelope of a successful single tRPC call. */
const TrpcResultEnvelopeSchema = z.object({
  result: z.object({
    data: z.object({ json: z.unknown() }),
  }),
})

/**
 * Superjson envelope of a refused single tRPC call. `message` is human text; a domain refusal also carries its stable
 * code at `data.i18n.code` (`personal-device.<reason>`, HTTP 500 / INTERNAL_SERVER_ERROR).
 */
const TrpcErrorEnvelopeSchema = z.object({
  error: z.object({
    json: z.object({
      message: z.string(),
      data: z.object({ code: z.string().optional(), i18n: z.object({ code: z.string() }).optional() }).optional(),
    }),
  }),
})

/**
 * What every session-minting auth mutation returns — the hub's LoginResult
 * wire shape. `refreshToken` is present only from a hub that has login
 * sessions (D812) AND was asked for one (`refreshable: true`); its absence is
 * how an older hub is told apart.
 */
const HubLoginResultSchema = z.object({
  token: z.string().min(1),
  user: z.object({
    id: z.string(),
    username: z.string(),
    isAdmin: z.boolean(),
  }),
  refreshToken: z.string().min(1).optional(),
})

export type HubAuthOutcome =
  | {
      readonly status: 'ok'
      readonly token: string
      readonly username: string
      /** `null` from a hub without refreshing sessions. */
      readonly refreshToken: string | null
    }
  | { readonly status: 'unauthorized' }
  | { readonly status: 'error'; readonly message: string }

/** One raw tRPC mutation, as the transport saw it. */
export type WireOutcome =
  | { readonly status: 'ok'; readonly data: unknown }
  /** 401 — the credential presented was refused. */
  | { readonly status: 'unauthorized'; readonly message: string | null }
  /** 403 — the caller is known but this call is not allowed. */
  | { readonly status: 'forbidden'; readonly message: string | null; readonly domainCode?: string | null }
  /** 404 — the hub has no such procedure (an older hub). */
  | { readonly status: 'missing' }
  /** Anything else: network, 5xx, 429, a 400 (an input this hub does not
   *  take), an unreadable answer. `httpStatus` when anything answered;
   *  `trpcCode` only when it was the hub, in its own envelope. */
  | { readonly status: 'error'; readonly message: string; readonly httpStatus?: number; readonly domainCode?: string | null; readonly trpcCode?: string }

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export interface TrpcMutationInput {
  readonly baseUrl: string
  readonly procedure: string
  /** Serialized as the superjson `json` payload; `undefined` for a void input. */
  readonly input?: unknown
  /** Sent as `Authorization: Bearer …`. */
  readonly bearer?: string
  readonly headers?: Record<string, string>
  /** 'include' on the cookie-authenticated exchange; omitted otherwise. */
  readonly credentials?: RequestCredentials
  readonly fetchFn?: FetchLike
  /** Abandon the request, its answer's body included, after this long (a network `error` outcome). Omitted = no bound. */
  readonly timeoutMs?: number
  /** Abandon it when the caller says so (a network `error` outcome). */
  readonly signal?: AbortSignal
  /**
   * For a call whose answer must not be lost (a session refresh): at `timeoutMs` the caller is let go as usual, but the
   * request stays open, and its answer is told here. Not after `signal`.
   */
  readonly onLate?: (outcome: WireOutcome) => void
}

/** Superjson's own encoding of `undefined` — what a tRPC client sends for a
 *  procedure called with no input. An empty body is not valid JSON there. */
const VOID_BODY = '{"json":null,"meta":{"values":["undefined"],"v":1}}'

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '')
}

interface ReadError {
  readonly message: string | null
  readonly domainCode: string | null
  readonly trpcCode?: string
}

async function readError(response: Answer): Promise<ReadError> {
  try {
    const parsed = TrpcErrorEnvelopeSchema.safeParse(await response.json())
    if (!parsed.success) return { message: null, domainCode: null }
    const { message, data } = parsed.data.error.json
    return { message, domainCode: data?.i18n?.code ?? null, ...(data?.code === undefined ? {} : { trpcCode: data.code }) }
  } catch {
    return { message: null, domainCode: null }
  }
}

async function readErrorMessage(response: Answer): Promise<string | null> {
  return (await readError(response)).message
}

/** The url of one tRPC procedure; a query carries its superjson input in the query string. */
export function trpcUrl(baseUrl: string, procedure: string, queryInput?: unknown): string {
  const base = `${trimTrailingSlash(baseUrl)}/trpc/${procedure}`
  return queryInput === undefined ? base : `${base}?input=${encodeURIComponent(JSON.stringify({ json: queryInput }))}`
}

/** What an answer is read from: a live one, or one that was stored (`readTrpcAnswer`). */
type Answer = Pick<Response, 'status' | 'ok' | 'json'>

/** An answer somebody else received and stored, read as if it had just come. */
export function readTrpcAnswer(status: number, body: string): Promise<WireOutcome> {
  return readOutcome({ status, ok: status >= 200 && status < 300, json: async () => JSON.parse(body) })
}

/** Reads a tRPC answer into the wire outcome, whichever verb carried it. */
async function readOutcome(response: Answer): Promise<WireOutcome> {
  if (response.status === 401) return { status: 'unauthorized', message: await readErrorMessage(response) }
  if (response.status === 403) {
    const refusal = await readError(response)
    return { status: 'forbidden', message: refusal.message, domainCode: refusal.domainCode }
  }
  if (response.status === 404) return { status: 'missing' }
  if (!response.ok) {
    const { domainCode, trpcCode } = await readError(response)
    return { status: 'error', message: `HTTP ${response.status}`, httpStatus: response.status, domainCode, ...(trpcCode === undefined ? {} : { trpcCode }) }
  }
  try {
    const envelope = TrpcResultEnvelopeSchema.parse(await response.json())
    return { status: 'ok', data: envelope.result.data.json }
  } catch {
    return { status: 'error', message: 'Unexpected response shape' }
  }
}

async function exchange(url: string, init: RequestInit, fetchFn: FetchLike): Promise<WireOutcome> {
  let response: Response
  try {
    response = await fetchFn(url, init)
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : 'Network request failed' }
  }
  return readOutcome(response)
}

/** A timer this late means the process was asleep: the answer may be waiting right behind it. */
const OVERDUE_MS = 1_000
const WOKEN_WAIT_MS = 2_000

/**
 * The limit and the caller's stop cover the whole exchange, the body too: a connection that dies after the headers
 * would otherwise be waited for without end. What arrives after either is ignored, but see `onLate`.
 */
function send(url: string, init: RequestInit, opts: Pick<TrpcMutationInput, 'fetchFn' | 'timeoutMs' | 'signal' | 'onLate'>): Promise<WireOutcome> {
  const { timeoutMs, signal: stop, onLate } = opts
  const fetchFn = opts.fetchFn ?? fetch
  if (timeoutMs === undefined && stop === undefined) return exchange(url, init, fetchFn)
  if (stop?.aborted === true) return Promise.resolve({ status: 'error', message: 'Request stopped' })
  const controller = new AbortController()
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null
    let ended = false
    let letGo = false
    const end = (outcome: WireOutcome): void => {
      if (ended) return
      ended = true
      if (timer !== null) clearTimeout(timer)
      stop?.removeEventListener('abort', onStop)
      if (letGo) onLate?.(outcome)
      else resolve(outcome)
    }
    const abandon = (message: string): void => {
      if (letGo) ended = true
      end({ status: 'error', message })
      controller.abort()
    }
    const onStop = (): void => abandon('Request stopped')
    const limit = (ms: number): void => {
      const due = Date.now() + ms
      timer = setTimeout(() => {
        if (onLate === undefined) return abandon('Request timed out')
        if (Date.now() - due > OVERDUE_MS) return limit(WOKEN_WAIT_MS)
        letGo = true
        resolve({ status: 'error', message: 'Request timed out' })
      }, ms)
    }
    if (timeoutMs !== undefined) limit(timeoutMs)
    stop?.addEventListener('abort', onStop)
    void exchange(url, { signal: controller.signal, ...init }, fetchFn).then(end)
  })
}

/** POST one tRPC mutation. Never throws — callers branch on the outcome. */
export function postTrpcMutation(opts: TrpcMutationInput): Promise<WireOutcome> {
  return send(
    trpcUrl(opts.baseUrl, opts.procedure),
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(opts.bearer !== undefined ? { authorization: `Bearer ${opts.bearer}` } : {}),
        ...(opts.headers ?? {}),
      },
      ...(opts.credentials !== undefined ? { credentials: opts.credentials } : {}),
      body: opts.input === undefined ? VOID_BODY : JSON.stringify({ json: opts.input }),
    },
    opts,
  )
}

/** GET one tRPC query (a cap method of kind `query`). Never throws. */
export function getTrpcQuery(opts: Omit<TrpcMutationInput, 'credentials' | 'headers'>): Promise<WireOutcome> {
  return send(
    trpcUrl(opts.baseUrl, opts.procedure, opts.input ?? {}),
    { method: 'GET', headers: { ...(opts.bearer !== undefined ? { authorization: `Bearer ${opts.bearer}` } : {}) } },
    opts,
  )
}

/**
 * POST a session-minting auth mutation and narrow the answer into a login
 * outcome. 401/403 → `unauthorized`; anything else unexpected → `error`.
 */
export async function postHubAuthMutation(opts: TrpcMutationInput): Promise<HubAuthOutcome> {
  const outcome = await postTrpcMutation(opts)
  if (outcome.status === 'unauthorized' || outcome.status === 'forbidden') {
    return { status: 'unauthorized' }
  }
  if (outcome.status === 'missing') return { status: 'error', message: 'HTTP 404' }
  if (outcome.status === 'error') return { status: 'error', message: outcome.message }
  const result = HubLoginResultSchema.safeParse(outcome.data)
  if (!result.success) return { status: 'error', message: 'Unexpected response shape' }
  return {
    status: 'ok',
    token: result.data.token,
    username: result.data.user.username,
    refreshToken: result.data.refreshToken ?? null,
  }
}
