// i18n-ok-file: transport diagnostics, logged only
/**
 * media-origin — which hub address the media data plane (`playPath`,
 * `posterPath`) is resolved against.
 *
 * The hub may declare a role for it (`localNetwork.getRoleEndpoints`, role
 * `media-library:media`): a list of addresses the media is better served from
 * than the one the app is connected to. No answer (empty list, an unknown
 * role, an older hub without the method, any failure) means the connected
 * `serverUrl`, exactly as before. With endpoints they are raced by the same
 * probe the connection uses (`raceCandidates`), the connected URL last as the
 * fallback; the winner is the media origin for that connection.
 */
import { raceCandidates, type CandidateProbeDeps, type CandidateRaceOutcome } from '../connection/candidate-probe.js'
import { dropMixedContentUrls } from '../connection/endpoint-discovery.js'
import { log } from '../lib/logger.js'

export const MEDIA_ROLE_ID = 'media-library:media'
export const MEDIA_RACE_TIMEOUT_MS = 1500
/** A hub that accepts the role call and never answers must not hold playback: after this the election is the connected hub. */
export const MEDIA_ROLE_DEADLINE_MS = 3000

export interface RoleEndpointsAnswer {
  readonly follow: string
  readonly baseUrls: readonly string[]
}

export type MediaOriginReason = 'role-timeout' | 'web-cross-origin' | 'connection' | 'role-empty' | 'role-failed' | 'race-winner' | 'race-failed'

export interface MediaOrigin {
  readonly url: string
  readonly reason: MediaOriginReason
}

export interface MediaOriginDeps {
  /** The hub's answer for the role; throws when the method is missing or the call fails. */
  readonly fetchRole: (roleId: string) => Promise<RoleEndpointsAnswer>
  readonly race: (urls: readonly string[], timeoutMs: number) => Promise<CandidateRaceOutcome>
  readonly pageProtocol: string | null
  /**
   * Set on web only (`window.location.origin`). A hub-served page authenticates
   * media with its own origin's cookie, and its `<video>` cannot carry a header,
   * so a winner on ANOTHER origin would turn direct play "unsupported": on web
   * only a same-origin winner is accepted.
   */
  readonly webPageOrigin?: string | null
}

/** Read the role through the tRPC escape hatch; a missing method throws. */
export async function fetchRoleEndpoints(client: Record<string, unknown> | null, roleId: string): Promise<RoleEndpointsAnswer> {
  const router = client?.['localNetwork'] as Record<string, unknown> | undefined
  const proc = router?.['getRoleEndpoints'] as { query?: unknown } | undefined
  const query = proc?.query
  if (typeof query !== 'function') throw new Error('localNetwork.getRoleEndpoints not available')
  const res = (await (query as (i: unknown) => Promise<unknown>)({ roleId })) as
    | { follow?: unknown; endpoints?: readonly { baseUrl?: unknown; kind?: unknown }[] }
    | undefined
  const baseUrls: string[] = []
  for (const e of Array.isArray(res?.endpoints) ? res.endpoints : []) {
    if (isUsableEndpoint(e)) baseUrls.push(e.baseUrl)
  }
  return { follow: typeof res?.follow === 'string' ? res.follow : 'connection', baseUrls }
}

interface UsableEndpoint {
  readonly baseUrl: string
}

function isUsableEndpoint(v: unknown): v is UsableEndpoint {
  if (typeof v !== 'object' || v === null) return false
  const { baseUrl, kind } = v as { baseUrl?: unknown; kind?: unknown }
  return typeof baseUrl === 'string' && baseUrl.length > 0 && kind !== 'loopback'
}

/** The origin of an absolute URL, or null. */
function originOf(url: string): string | null {
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

export function raceDeps(): CandidateProbeDeps {
  return { fetchImpl: (url, init) => fetch(url, init), now: () => Date.now() }
}

export async function resolveMediaOrigin(serverUrl: string, deps: MediaOriginDeps): Promise<MediaOrigin> {
  const settle = (origin: MediaOrigin, extra?: Record<string, unknown>): MediaOrigin => {
    log.info('media', 'media origin chosen', { origin: origin.url, reason: origin.reason, serverUrl, ...extra })
    return origin
  }
  let answer: RoleEndpointsAnswer
  try {
    const timedOut = Symbol('role-timeout')
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<typeof timedOut>((resolve) => {
      timer = setTimeout(() => resolve(timedOut), MEDIA_ROLE_DEADLINE_MS)
    })
    const got = await Promise.race([deps.fetchRole(MEDIA_ROLE_ID), deadline]).finally(() => clearTimeout(timer))
    if (got === timedOut) return settle({ url: serverUrl, reason: 'role-timeout' }, { deadlineMs: MEDIA_ROLE_DEADLINE_MS })
    answer = got
  } catch (e) {
    return settle({ url: serverUrl, reason: 'role-failed' }, { error: e instanceof Error ? e.message : String(e) })
  }
  const declared = dropMixedContentUrls(answer.baseUrls, deps.pageProtocol)
  if (declared.length === 0) {
    return settle({ url: serverUrl, reason: answer.baseUrls.length === 0 ? 'role-empty' : 'race-failed' }, { follow: answer.follow })
  }
  const candidates = declared.includes(serverUrl) ? declared : [...declared, serverUrl]
  try {
    const outcome = await deps.race(candidates, MEDIA_RACE_TIMEOUT_MS)
    if (outcome.winner !== null) {
      const page = deps.webPageOrigin ?? null
      if (page !== null && originOf(outcome.winner) !== page) {
        return settle({ url: serverUrl, reason: 'web-cross-origin' }, { rejected: outcome.winner, pageOrigin: page })
      }
      return settle({ url: outcome.winner, reason: outcome.winner === serverUrl ? 'connection' : 'race-winner' }, { candidates: candidates.length })
    }
    return settle({ url: serverUrl, reason: 'race-failed' }, { candidates: candidates.length })
  } catch (e) {
    return settle({ url: serverUrl, reason: 'race-failed' }, { error: e instanceof Error ? e.message : String(e) })
  }
}
