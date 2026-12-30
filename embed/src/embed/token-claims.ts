/**
 * token-claims: what the login of this page says of itself. Read, never verified: it decides what is drawn, and the hub
 * decides what is allowed.
 */
export type TokenClaims = Readonly<Record<string, unknown>>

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

/** `null`: a login that this page cannot read. */
export function claimsOf(token: string): TokenClaims | null {
  const segment = token.split('.')[1]
  const json = segment === undefined ? null : decodeBase64Url(segment)
  if (json === null) return null
  try {
    const claims: unknown = JSON.parse(json)
    return typeof claims === 'object' && claims !== null ? { ...claims } : null
  } catch {
    return null
  }
}

/** The login of the live view inside a notification: one camera, a few minutes. */
export const isNotificationLogin = (claims: TokenClaims | null): boolean => claims?.kind === 'live-view'
