/**
 * server-reachability — does a SAVED server's hub answer, and is it OUR hub, pure (planning#1223).
 *
 * A server that is not the active one has no live connection, and its saved session may have expired: asking it
 * something authenticated mixes "the hub is down" with "my token is old". This asks only the auth-free, public
 * `/api/release-identity`, at every saved address at once under one short bound. A bare `/health` is not enough: any web
 * server answers 2xx, so a foreign device on a stale cached address would show the server as available. An address
 * counts only when its body parses as a release identity (both version fields present, each a string or null); a
 * 2xx JSON body that is not an identity failed for that address. An older hub without the route (404, or its web app's
 * HTML) is accepted only through a strict `/health` body of exactly `{ "ok": true }`. Three answers, never a guess: before the answer the state is
 * `unknown` (a hollow dot, no claim that the hub is absent); one verified address is `reachable`; none is
 * `unreachable`. "Signed out" is not here: it comes from the stored session, not the network.
 *
 * The verified addresses are also the only ones a saved refresh token may be sent to (`renew-across-candidates.ts`).
 */

export type ServerReachability = 'unknown' | 'reachable' | 'unreachable'

/** Same bound as the discovery pick: a LAN answers in tens of ms, a dead address must not hold the row. */
export const SERVER_REACH_TIMEOUT_MS = 1500

/** The public identity path of a hub (versions only, no topology). */
export const RELEASE_IDENTITY_PATH = '/api/release-identity'

/** What the hub says about itself; `serverVersion` is kept for later, not rendered. */
export interface HubIdentity {
  readonly productVersion: string | null
  readonly serverVersion: string | null
}

export interface IdentityProbeDeps {
  readonly fetchImpl: (url: string, init: { signal: AbortSignal }) => Promise<{ status: number; json: () => Promise<unknown> }>
}

export function identityProbeDeps(): IdentityProbeDeps {
  return { fetchImpl: (url, init) => fetch(url, init) }
}

export interface VerifiedCandidate {
  readonly url: string
  readonly identity: HubIdentity
}

const stringOrNull = (v: unknown): v is string | null => v === null || typeof v === 'string'

/** A release identity, or null for any other body. */
export function parseHubIdentity(body: unknown): HubIdentity | null {
  if (typeof body !== 'object' || body === null) return null
  const productVersion: unknown = Reflect.get(body, 'productVersion')
  const serverVersion: unknown = Reflect.get(body, 'serverVersion')
  if (!stringOrNull(productVersion) || !stringOrNull(serverVersion)) return null
  return { productVersion, serverVersion }
}

const HEALTH_PATH = '/health'

/** An old hub has no identity route; its `/health` answers exactly `{ "ok": true }`, and nothing else qualifies. */
function isHealthyBody(body: unknown): boolean {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return false
  const keys = Object.keys(body)
  return keys.length === 1 && keys[0] === 'ok' && Reflect.get(body, 'ok') === true
}

type Fetched = { readonly status: number; readonly body: unknown } | 'not-json' | null

async function fetchJson(url: string, path: string, timeoutMs: number, deps: IdentityProbeDeps): Promise<Fetched> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await deps.fetchImpl(`${url.replace(/\/+$/, '')}${path}`, { signal: controller.signal })
    try {
      return { status: res.status, body: await res.json() }
    } catch {
      return res.status >= 200 && res.status < 300 ? 'not-json' : { status: res.status, body: null }
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Is this address a Dominevo hub: its release identity parses; when the route is missing (an older hub answers
 * 404, or its web app answers HTML there) the strict `/health` body stands in. A 2xx JSON body that is not an
 * identity is a foreign host, with no fallback.
 */
export async function probeIdentity(url: string, timeoutMs: number, deps: IdentityProbeDeps): Promise<HubIdentity | null> {
  const identity = await fetchJson(url, RELEASE_IDENTITY_PATH, timeoutMs, deps)
  if (identity === null) return null
  if (identity !== 'not-json' && identity.status >= 200 && identity.status < 300) return parseHubIdentity(identity.body)
  if (identity !== 'not-json' && identity.status !== 404) return null
  const health = await fetchJson(url, HEALTH_PATH, timeoutMs, deps)
  if (health === null || health === 'not-json' || health.status < 200 || health.status >= 300) return null
  return isHealthyBody(health.body) ? { productVersion: null, serverVersion: null } : null
}

/** The addresses that answered as a Dominevo hub, in the order given. Never throws. */
export async function verifyServerCandidates(
  candidates: readonly string[],
  deps: IdentityProbeDeps,
  timeoutMs: number = SERVER_REACH_TIMEOUT_MS,
): Promise<readonly VerifiedCandidate[]> {
  const answers = await Promise.all(candidates.map(async (url) => ({ url, identity: await probeIdentity(url, timeoutMs, deps) })))
  return answers.flatMap(({ url, identity }) => (identity === null ? [] : [{ url, identity }]))
}

/** The answered states only: `unknown` is the absence of an answer. */
export async function probeServerReachability(
  candidates: readonly string[],
  deps: IdentityProbeDeps,
  timeoutMs: number = SERVER_REACH_TIMEOUT_MS,
): Promise<Exclude<ServerReachability, 'unknown'>> {
  return (await verifyServerCandidates(candidates, deps, timeoutMs)).length > 0 ? 'reachable' : 'unreachable'
}
