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
 * Only a token that positively names a share-view grant without talk hides the
 * control. A token the page cannot read (opaque, relay-authenticated with no
 * token, no `scopes` claim) keeps today's behaviour: the control stays.
 */

interface ShareViewScopeShape {
  readonly type: 'share-view'
  readonly grant?: { readonly talk?: unknown }
}

function isShareViewScope(scope: unknown): scope is ShareViewScopeShape {
  return typeof scope === 'object' && scope !== null && (scope as { type?: unknown }).type === 'share-view'
}

function decodeBase64Url(segment: string): string | null {
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/')
    const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4))
    return decodeURIComponent(
      Array.from(binary, (c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join(''),
    )
  } catch {
    return null
  }
}

function scopesOf(token: string): readonly unknown[] | null {
  const segments = token.split('.')
  if (segments.length < 2 || segments[1] === undefined) return null
  const json = decodeBase64Url(segments[1])
  if (json === null) return null
  try {
    const claims: unknown = JSON.parse(json)
    const scopes = typeof claims === 'object' && claims !== null ? (claims as { scopes?: unknown }).scopes : undefined
    return Array.isArray(scopes) ? scopes : null
  } catch {
    return null
  }
}

/** False only when the token carries a share-view grant that does not allow talk-back. */
export function tokenAllowsTalk(token: string | undefined): boolean {
  if (token === undefined || token.length === 0) return true
  const scopes = scopesOf(token)
  if (scopes === null) return true
  const share = scopes.find(isShareViewScope)
  if (share === undefined) return true
  return share.grant?.talk === true
}
