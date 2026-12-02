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

export interface RoleEndpointsAnswer {
  readonly follow: string
  readonly baseUrls: readonly string[]
}

export type MediaOriginReason = 'connection' | 'role-empty' | 'role-failed' | 'race-winner' | 'race-failed'

export interface MediaOrigin {
  readonly url: string
  readonly reason: MediaOriginReason
}

export interface MediaOriginDeps {
  /** The hub's answer for the role; throws when the method is missing or the call fails. */
  readonly fetchRole: (roleId: string) => Promise<RoleEndpointsAnswer>
  readonly race: (urls: readonly string[], timeoutMs: number) => Promise<CandidateRaceOutcome>
  readonly pageProtocol: string | null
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
  const endpoints = Array.isArray(res?.endpoints) ? res.endpoints : []
  const baseUrls = endpoints
    .filter((e) => typeof e.baseUrl === 'string' && e.baseUrl.length > 0 && e.kind !== 'loopback')
    .map((e) => e.baseUrl as string)
  return { follow: typeof res?.follow === 'string' ? res.follow : 'connection', baseUrls }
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
    answer = await deps.fetchRole(MEDIA_ROLE_ID)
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
      return settle({ url: outcome.winner, reason: outcome.winner === serverUrl ? 'connection' : 'race-winner' }, { candidates: candidates.length })
    }
    return settle({ url: serverUrl, reason: 'race-failed' }, { candidates: candidates.length })
  } catch (e) {
    return settle({ url: serverUrl, reason: 'race-failed' }, { error: e instanceof Error ? e.message : String(e) })
  }
}
