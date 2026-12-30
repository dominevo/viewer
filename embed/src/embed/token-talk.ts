/**
 * token-talk — does the credential this embed holds carry talk-back?
 *
 * A view-only share token holds a `share-view` scope whose grant has no
 * `talk: true` (opt-in at mint time). The embed already holds the token, and it
 * is a JWT whose `scopes` claim is the same vocabulary the hub enforces, so the
 * answer comes from the credential itself — no URL flag. This only decides
 * whether the control is DRAWN; the hub still refuses the call without the
 * scope.
 *
 * The login of the live view in a notification has no scopes: it says `talk` by
 * itself, and the hub takes nothing but `true` for a yes.
 *
 * Only a token that positively names a grant without talk hides the control. A token the page cannot read (opaque, relay-authenticated with no
 * token, no `scopes` claim) keeps today's behaviour: the control stays.
 */
import { claimsOf, isNotificationLogin } from './token-claims'

interface ShareViewScopeShape {
  readonly type: 'share-view'
  readonly grant?: { readonly talk?: unknown }
}

function isShareViewScope(scope: unknown): scope is ShareViewScopeShape {
  return typeof scope === 'object' && scope !== null && (scope as { type?: unknown }).type === 'share-view'
}

/** False only when the token says that it does not allow talk-back. */
export function tokenAllowsTalk(token: string | undefined): boolean {
  if (token === undefined || token.length === 0) return true
  const claims = claimsOf(token)
  if (isNotificationLogin(claims)) return claims?.talk === true
  const scopes = claims?.scopes
  if (!Array.isArray(scopes)) return true
  const share = scopes.find(isShareViewScope)
  if (share === undefined) return true
  return share.grant?.talk === true
}
