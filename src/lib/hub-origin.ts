/**
 * hub-origin — is this address on the connected hub?
 *
 * The one test every "attach the hub credential" decision asks, kept free of any
 * React or provider import so a pure module can use it.
 */

/** True when `url` is on the same origin as the connected hub (`serverUrl`); false for any other origin, an unparseable address or no hub. */
export function isHubOrigin(serverUrl: string | null, url: string): boolean {
  if (serverUrl === null) return false
  try {
    return new URL(url).origin === new URL(serverUrl).origin
  } catch {
    return false
  }
}

/** Request headers by name. */
export type RequestHeaders = Readonly<Record<string, string>>

const CREDENTIAL_HEADER = 'authorization'

/**
 * The headers a request to `url` may carry: all of them on the connected hub's
 * origin, and everywhere else all but the credential (`Authorization`, any
 * case). The token belongs to one hub: an address on another origin, even one
 * the hub itself handed out, is fetched without it.
 */
export function headersForOrigin(serverUrl: string | null, url: string, headers: RequestHeaders | undefined): Record<string, string> {
  if (headers === undefined) return {}
  if (isHubOrigin(serverUrl, url)) return { ...headers }
  return Object.fromEntries(Object.entries(headers).filter(([name]) => name.toLowerCase() !== CREDENTIAL_HEADER))
}
