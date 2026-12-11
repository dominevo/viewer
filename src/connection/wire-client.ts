// i18n-ok-file: transport and diagnostic messages, logged; a screen shows its own translated copy
/**
 * A hub client for a server that is NOT the active one (planning#1118).
 *
 * The live `System` (WebSocket, subscriptions, players) exists for the active server only; a settings page for
 * another saved server needs a handful of authenticated calls with THAT server's saved session. This client is the
 * same shape the SDK's tRPC client has (`client.auth.listOwnSessions.query()` / `.mutate(input)`), over the raw
 * wire (`hub-auth-wire.ts`), so a section written against the live client runs unchanged against it.
 *
 * Errors are thrown the way the SDK client throws them where the app reads them: `data.code` carries the tRPC code
 * (`UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`), so `isUnauthorizedError` / `isMissingProcedureError` keep working.
 * A hub that answers nothing at any candidate address throws a `HubUnreachableError`.
 */
import { getTrpcQuery, postTrpcMutation, type FetchLike, type WireOutcome } from '../auth/hub-auth-wire.js'

/** Each call is bounded: a dead address must not hold a page on a spinner. */
export const WIRE_CALL_TIMEOUT_MS = 8_000

/** No candidate address answered. */
export class HubUnreachableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'HubUnreachableError'
  }
}

/** A refused call, carrying the tRPC code where the app looks for it. */
export class WireCallError extends Error {
  readonly data: { readonly code: string }
  constructor(code: string, message: string) {
    super(message)
    this.name = 'WireCallError'
    this.data = { code }
  }
}

export interface WireSession {
  readonly token: string
  readonly candidates: readonly string[]
}

export interface WireClientOptions {
  /**
   * The server's session NOW: its access token (renewed when expired) and the addresses to try in order; `null` = no
   * session. `renew: true` asks for a renewal even though the token still looks usable (the hub refused it).
   */
  readonly session: (opts?: { readonly renew?: boolean }) => Promise<WireSession | null>
  readonly fetchFn?: FetchLike
}

type Verb = 'query' | 'mutate'

/** Reached the hub (any HTTP answer) as opposed to a network failure. */
function answered(outcome: WireOutcome): boolean {
  return outcome.status !== 'error' || outcome.httpStatus !== undefined
}

async function callOnce(
  verb: Verb,
  baseUrl: string,
  procedure: string,
  input: unknown,
  bearer: string,
  fetchFn: FetchLike | undefined,
): Promise<WireOutcome> {
  const common = {
    baseUrl,
    procedure,
    bearer,
    timeoutMs: WIRE_CALL_TIMEOUT_MS,
    ...(input !== undefined ? { input } : {}),
    ...(fetchFn !== undefined ? { fetchFn } : {}),
  }
  return verb === 'query' ? getTrpcQuery(common) : postTrpcMutation(common)
}

function unwrap(outcome: WireOutcome): unknown {
  switch (outcome.status) {
    case 'ok':
      return outcome.data
    case 'unauthorized':
      throw new WireCallError('UNAUTHORIZED', outcome.message ?? 'UNAUTHORIZED')
    case 'forbidden':
      throw new WireCallError('FORBIDDEN', outcome.message ?? 'FORBIDDEN')
    case 'missing':
      throw new WireCallError('NOT_FOUND', 'No procedure found on path')
    case 'error':
      throw new Error(outcome.message)
  }
}

async function attempt(options: WireClientOptions, session: WireSession, verb: Verb, procedure: string, input: unknown): Promise<unknown> {
  let last: WireOutcome | null = null
  for (const baseUrl of session.candidates) {
    const outcome = await callOnce(verb, baseUrl, procedure, input, session.token, options.fetchFn)
    if (answered(outcome)) return unwrap(outcome)
    last = outcome
  }
  throw new HubUnreachableError(last !== null && last.status === 'error' ? last.message : 'No address to try')
}

function isUnauthorized(err: unknown): boolean {
  return err instanceof WireCallError && err.data.code === 'UNAUTHORIZED'
}

/**
 * The one call: the token, then the candidates in order until one ANSWERS. A 401 mid-call renews the session once
 * and retries that call once; a renewal that yields nothing new surfaces as UNAUTHORIZED (signed out).
 */
export async function wireCall(options: WireClientOptions, verb: Verb, procedure: string, input: unknown): Promise<unknown> {
  const session = await options.session()
  if (session === null) throw new WireCallError('UNAUTHORIZED', 'UNAUTHORIZED')
  try {
    return await attempt(options, session, verb, procedure, input)
  } catch (err) {
    if (!isUnauthorized(err)) throw err
    const renewed = await options.session({ renew: true })
    if (renewed === null || renewed.token === session.token) throw err
    return attempt(options, renewed, verb, procedure, input)
  }
}

function node(options: WireClientOptions, path: readonly string[]): unknown {
  // A function target, so `client.auth.x` is callable-shaped for a Proxy and never confused with a value.
  return new Proxy(() => undefined, {
    get(_target, key) {
      // Never a thenable: `await client` must not wait on a procedure path called `then`.
      if (typeof key !== 'string' || key === 'then') return undefined
      if (key === 'query' || key === 'mutate') {
        return (input?: unknown) => wireCall(options, key, path.join('.'), input)
      }
      return node(options, [...path, key])
    },
  })
}

/**
 * A client shaped like the SDK's tRPC client over the wire. Documented type boundary: the caller names the
 * procedures it uses by the structural interface it already has (`AuthSelfServiceClient`).
 */
export function createWireClient<TClient extends object>(options: WireClientOptions): TClient {
  // Documented type boundary: a Proxy answers any path; `TClient` names the ones the caller uses.
  return node(options, []) as TClient
}
