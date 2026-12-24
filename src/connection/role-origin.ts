// i18n-ok-file: transport diagnostics, logged only
/**
 * role-origin — which hub address a data plane that declares a role (the media bytes of the Media
 * app, a plugin's media through the kit) is resolved against. The viewer's media screens and the
 * plugin kit's `useKitMediaOrigin` share it; `media/media-origin.ts` binds it to the media role.
 *
 * The hub may declare a role for it (`localNetwork.getRoleEndpoints`, e.g. role
 * `media-library:media`): a list of addresses the media is better served from
 * than the one the app is connected to. No answer (empty list, an unknown
 * role, an older hub without the method, any failure) means the connected
 * `serverUrl`, exactly as before. With endpoints they are raced by the same
 * probe the connection uses (`raceCandidates`), the connected URL last as the
 * fallback; the winner is the media origin for that connection.
 *
 * A winner that is not the connected hub is written to `trusted-origins.ts` BEFORE it is handed
 * out, so the sign-in can follow the address; a hub reached over https never races a clear-text
 * address, on any platform (the token would leave the encrypted connection).
 */
import { raceCandidates, type CandidateProbeDeps, type CandidateRaceOutcome } from '../connection/candidate-probe.js'
import { dropMixedContentUrls } from '../connection/endpoint-discovery.js'
import { log } from '../lib/logger.js'
import { isClearTextForHub, recordElectedOrigin } from './trusted-origins.js'

export const ROLE_RACE_TIMEOUT_MS = 1500
/** A hub that accepts the role call and never answers must not hold playback: after this the election is the connected hub. */
export const ROLE_DEADLINE_MS = 3000

export interface RoleEndpointsAnswer {
  readonly follow: string
  readonly baseUrls: readonly string[]
}

/**
 * Why the origin is what it is. `none-usable`: the hub declared addresses and every one was
 * refused before any race (plain http on an https page, or clear text for a hub reached over
 * https). `winner-untrusted`: the race had a winner the sign-in may not follow. `race-failed`:
 * a race ran and nobody answered, or it threw.
 */
export type RoleOriginReason =
  | 'role-timeout'
  | 'web-cross-origin'
  | 'connection'
  | 'role-empty'
  | 'role-failed'
  | 'race-winner'
  | 'race-failed'
  | 'none-usable'
  | 'winner-untrusted'

export interface RoleOrigin {
  readonly url: string
  readonly reason: RoleOriginReason
}

export interface RoleOriginDeps {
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

export async function resolveRoleOrigin(roleId: string, serverUrl: string, deps: RoleOriginDeps): Promise<RoleOrigin> {
  const settle = (origin: RoleOrigin, extra?: Record<string, unknown>): RoleOrigin => {
    log.info('media', 'role origin chosen', { role: roleId, origin: origin.url, reason: origin.reason, serverUrl, ...extra })
    return origin
  }
  let answer: RoleEndpointsAnswer
  try {
    const timedOut = Symbol('role-timeout')
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<typeof timedOut>((resolve) => {
      timer = setTimeout(() => resolve(timedOut), ROLE_DEADLINE_MS)
    })
    const got = await Promise.race([deps.fetchRole(roleId), deadline]).finally(() => clearTimeout(timer))
    if (got === timedOut) return settle({ url: serverUrl, reason: 'role-timeout' }, { deadlineMs: ROLE_DEADLINE_MS })
    answer = got
  } catch (e) {
    return settle({ url: serverUrl, reason: 'role-failed' }, { error: e instanceof Error ? e.message : String(e) })
  }
  const declared = dropMixedContentUrls(answer.baseUrls, deps.pageProtocol).filter((url) => !isClearTextForHub(serverUrl, url))
  if (declared.length === 0) {
    return settle({ url: serverUrl, reason: answer.baseUrls.length === 0 ? 'role-empty' : 'none-usable' }, { follow: answer.follow, declared: answer.baseUrls.length })
  }
  const candidates = declared.includes(serverUrl) ? declared : [...declared, serverUrl]
  try {
    const outcome = await deps.race(candidates, ROLE_RACE_TIMEOUT_MS)
    if (outcome.winner !== null) {
      const page = deps.webPageOrigin ?? null
      if (page !== null && originOf(outcome.winner) !== page) {
        return settle({ url: serverUrl, reason: 'web-cross-origin' }, { rejected: outcome.winner, pageOrigin: page })
      }
      if (outcome.winner === serverUrl) return settle({ url: serverUrl, reason: 'connection' }, { candidates: candidates.length })
      // Trusted first, handed out second: an address nobody may send the sign-in to is not an origin.
      if (!recordElectedOrigin(serverUrl, outcome.winner)) return settle({ url: serverUrl, reason: 'winner-untrusted' }, { candidates: candidates.length })
      return settle({ url: outcome.winner, reason: 'race-winner' }, { candidates: candidates.length })
    }
    return settle({ url: serverUrl, reason: 'race-failed' }, { candidates: candidates.length })
  } catch (e) {
    return settle({ url: serverUrl, reason: 'race-failed' }, { error: e instanceof Error ? e.message : String(e) })
  }
}
