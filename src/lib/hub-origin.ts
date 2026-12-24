/**
 * hub-origin — is this address on the connected hub?
 *
 * The strict half of the credential rule, kept free of any React or provider
 * import so a pure module can use it. Whether an address may carry the sign-in
 * is `mayCarryHubCredential` (`connection/trusted-origins.ts`), which also
 * accepts an address elected for the hub; this one is for a surface that must
 * stay on the connected hub alone.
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
