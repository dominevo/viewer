/**
 * Renewing a session while the app is closed (planning#1317): a position report needs a live access token, and no
 * screen is there to renew it or to react to the answer.
 *
 * It goes through the SAME renewer as the app (`app/shared-renewer.ts`): the hub ends a session whose rotated-out
 * refresh token is presented again, so two renewers would sign the person out. What differs is what an answer may do:
 *
 *  - a renewed token is stored by the renewer and told to the app, which may be alive behind the lock screen;
 *  - a refusal does nothing here. No token is cleared, nobody is signed out, and it does not count against the device
 *    certificate: the app asks again when it is opened, and decides then. The same dead session is not asked twice.
 *    The caller is told of it (`onRefused`), for a server the app does not have on screen;
 *  - no refresh token to be read is "not now": a keychain that is still locked after a restart answers the same as an
 *    empty one. The renewer is then not asked at all, so its single flight never holds an answer that the app, joining
 *    it, would take for the end of the session.
 */
import type { FetchLike } from './hub-auth-wire.js'
import type { SessionRenewer, SessionVault } from './session-renewer.js'

export interface BackgroundRenewed {
  readonly serverId: string
  readonly token: string
}

const listeners = new Set<(renewed: BackgroundRenewed) => void>()

/** The app hears of a token renewed behind it. Answers the unsubscribe. */
export function onRenewedInBackground(listener: (renewed: BackgroundRenewed) => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export type BackgroundRenewal =
  | { readonly status: 'renewed'; readonly token: string }
  /** The hub said no. Only the opened app may conclude anything from it. */
  | { readonly status: 'refused' }
  /** Nothing to renew with now, or the session is not the one this was started for any more. */
  | { readonly status: 'not-now' }
  | { readonly status: 'failed' }

export interface BackgroundRenewalRequest {
  /** An address already proven to be the hub. */
  readonly serverUrl: string
  readonly currentToken: string
  readonly fetchFn?: FetchLike
}

export interface BackgroundRenewerDeps {
  readonly renewer: SessionRenewer
  readonly vault: Pick<SessionVault, 'getRefreshToken'>
  readonly onRefused?: (serverId: string) => void
}

export type BackgroundRenewer = (serverId: string, request: BackgroundRenewalRequest) => Promise<BackgroundRenewal>

export function createBackgroundRenewer({ renewer, vault, onRefused }: BackgroundRenewerDeps): BackgroundRenewer {
  /** Per server, the access token of the session the hub refused to renew. */
  const refused = new Map<string, string>()
  return async (serverId, request) => {
    if (refused.get(serverId) === request.currentToken) return { status: 'refused' }
    const session = renewer.generation(serverId)
    if ((await vault.getRefreshToken(serverId)) === null || renewer.generation(serverId) !== session) return { status: 'not-now' }
    const outcome = await renewer.renew(serverId, { ...request, client: null, background: true })
    if (renewer.generation(serverId) !== session) return { status: 'not-now' }
    switch (outcome.status) {
      case 'renewed':
        for (const listener of listeners) listener({ serverId, token: outcome.token })
        return { status: 'renewed', token: outcome.token }
      case 'refused':
        refused.set(serverId, request.currentToken)
        onRefused?.(serverId)
        return { status: 'refused' }
      case 'failed':
        return { status: 'failed' }
      case 'unavailable':
      case 'superseded':
      case 'replaced':
        return { status: 'not-now' }
    }
  }
}
