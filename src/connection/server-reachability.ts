/**
 * server-reachability — does a SAVED server's hub answer, and is it OUR hub, pure (planning#1223).
 *
 * A server that is not the active one has no live connection, and its saved session may have expired: asking it
 * something authenticated mixes "the hub is down" with "my token is old". This asks only the auth-free, public
 * `/api/release-identity`, at every saved address at once under one short bound. `/health` is not enough: any web
 * server answers 2xx, so a foreign device on a stale cached address would show the server as available. An address
 * counts only when its body parses as a release identity (both version fields present, each a string or null); a
 * 2xx with any other body failed for that address. Three answers, never a guess: before the answer the state is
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

async function probeIdentity(url: string, timeoutMs: number, deps: IdentityProbeDeps): Promise<HubIdentity | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await deps.fetchImpl(`${url.replace(/\/+$/, '')}${RELEASE_IDENTITY_PATH}`, { signal: controller.signal })
    if (res.status < 200 || res.status >= 300) return null
    return parseHubIdentity(await res.json())
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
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
