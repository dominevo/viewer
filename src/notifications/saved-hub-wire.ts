/**
 * Reaching a saved hub that is NOT the active one (planning#1292): the app holds one live client, for the active
 * server. Another saved server is called the way a removed one is (`removed-hub-wire.ts`) — the raw tRPC wire with the
 * session the store keeps for that server. An access token the hub no longer accepts is renewed once with the stored
 * refresh token, and the renewed pair is written back to the store, so the next connection to that hub starts from it.
 */
import { z } from 'zod'
import type { BackgroundRenewer } from '../auth/background-renewal.js'
import { postTrpcMutation, type FetchLike, type WireOutcome } from '../auth/hub-auth-wire.js'
import type { ServerConfig, SessionWrite } from '../connection/server-store.js'

/** The slice of `ServerStore` a call needs; the live one is a `ServerStore`. */
export interface SavedHubStore {
  getServers(): Promise<ServerConfig[]>
  getToken(serverId: string): Promise<string | null>
  getRefreshToken(serverId: string): Promise<string | null>
  setSession(serverId: string, write: SessionWrite): Promise<void>
}

export type SavedHubLookup =
  | { readonly kind: 'found'; readonly caller: SavedHubCaller }
  | { readonly kind: 'unknown-server' }
  | { readonly kind: 'no-session' }

export interface SavedHubCaller {
  /** One mutation; rejects with a `SavedHubCallError` on any answer but ok. */
  mutate(procedure: string, input: unknown, timeoutMs: number): Promise<unknown>
}

/** A refused or failed call. `data.i18n.code` is the hub's own domain code, where `domainCodeOf` reads it. */
export class SavedHubCallError extends Error {
  readonly data: { readonly i18n: { readonly code: string } } | undefined
  constructor(message: string, domainCode: string | null | undefined) {
    super(message)
    this.name = 'SavedHubCallError'
    this.data = domainCode === null || domainCode === undefined ? undefined : { i18n: { code: domainCode } }
  }
}

const RefreshSchema = z.object({ token: z.string().min(1), refreshToken: z.string().min(1).optional() })

function failure(outcome: Exclude<WireOutcome, { status: 'ok' }>): SavedHubCallError {
  const domainCode = outcome.status === 'forbidden' || outcome.status === 'error' ? outcome.domainCode : undefined
  const message = outcome.status === 'missing' ? 'procedure missing' : (outcome.message ?? outcome.status)
  return new SavedHubCallError(message, domainCode)
}

/**
 * The saved server `serverId`, with its stored session; never the live client, never the active server's. `renewWith`
 * is the app's one renewer: with the app running it must be given, or this renewal could meet another of the same hub.
 */
export async function openSavedHub(store: SavedHubStore, serverId: string, fetchFn?: FetchLike, renewWith?: BackgroundRenewer): Promise<SavedHubLookup> {
  const found = (await store.getServers()).find((candidate) => candidate.id === serverId)
  if (found === undefined) return { kind: 'unknown-server' }
  const baseUrl = found.serverUrl
  let token = await store.getToken(serverId)
  if (token === null) return { kind: 'no-session' }
  const fetchOpt = fetchFn === undefined ? {} : { fetchFn }

  async function renew(): Promise<boolean> {
    if (renewWith !== undefined && token !== null) {
      const renewed = await renewWith(serverId, { serverUrl: baseUrl, currentToken: token, ...fetchOpt })
      if (renewed.status !== 'renewed') return false
      token = renewed.token
      return true
    }
    const refreshToken = await store.getRefreshToken(serverId)
    if (refreshToken === null) return false
    const outcome = await postTrpcMutation({ baseUrl, procedure: 'auth.refreshSession', input: { refreshToken }, timeoutMs: 15_000, ...fetchOpt })
    if (outcome.status !== 'ok') return false
    const parsed = RefreshSchema.safeParse(outcome.data)
    if (!parsed.success) return false
    token = parsed.data.token
    await store.setSession(serverId, {
      token,
      refresh: parsed.data.refreshToken === undefined ? { kind: 'keep' } : { kind: 'replace', token: parsed.data.refreshToken },
    })
    return true
  }

  const post = (procedure: string, input: unknown, timeoutMs: number): Promise<WireOutcome> =>
    postTrpcMutation({ baseUrl, procedure, input, ...(token === null ? {} : { bearer: token }), timeoutMs, ...fetchOpt })

  return {
    kind: 'found',
    caller: {
      async mutate(procedure, input, timeoutMs) {
        let outcome = await post(procedure, input, timeoutMs)
        if (outcome.status === 'unauthorized' && (await renew())) outcome = await post(procedure, input, timeoutMs)
        if (outcome.status === 'ok') return outcome.data
        throw failure(outcome)
      },
    },
  }
}
