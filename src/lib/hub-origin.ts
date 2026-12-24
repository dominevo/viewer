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
