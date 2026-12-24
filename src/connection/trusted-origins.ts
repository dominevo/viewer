/**
 * trusted-origins — which addresses may carry the hub sign-in.
 *
 * ONE rule, asked by every surface that attaches the credential to an address
 * it did not build itself (the plugin kit's `useAuthHeaders`, a download, a
 * share): the connected hub's own origin, or an origin the role election
 * (`role-origin.ts`) settled on FOR THAT HUB. The election writes its winner
 * here before it hands the address out, so whoever receives an elected address
 * can already send the sign-in to it, and a plugin never has to know there was
 * a race.
 *
 * Keyed by the hub the election ran for: an address elected while connected to
 * one hub means nothing once another is connected. Dropped with the rest of the
 * previous hub's answers (`dropPreviousHubCache`) and on sign-out.
 *
 * A hub reached over https never elects a clear-text address: the token would
 * leave the encrypted connection it was issued on.
 *
 * Read at CALL time, never captured: a function a caller memoised before the
 * election answered must not keep saying "no".
 */
import { snapshotPageOrigin } from '../data/snapshot-image-auth.js'
import { isHubOrigin, type RequestHeaders } from '../lib/hub-origin.js'

/** Hub origin to the origins elected for it. */
const electedByHub = new Map<string, Set<string>>()

interface ParsedOrigin {
  readonly origin: string
  readonly protocol: string
}

function parse(url: string, base?: string): ParsedOrigin | null {
  try {
    const parsed = new URL(url, base)
    return { origin: parsed.origin, protocol: parsed.protocol }
  } catch {
    return null
  }
}

/** True when `url` is plain http while the hub is reached over https: the sign-in must never go there. */
export function isClearTextForHub(serverUrl: string, url: string): boolean {
  return parse(serverUrl)?.protocol === 'https:' && parse(url)?.protocol === 'http:'
}

/**
 * Remember that the election for `serverUrl` settled on `url`. False, and
 * nothing remembered, when the address cannot be trusted with the sign-in (not
 * an address, or clear text for an https hub): the caller must then not use it.
 */
export function recordElectedOrigin(serverUrl: string, url: string): boolean {
  const hub = parse(serverUrl)
  const elected = parse(url)
  if (hub === null || elected === null || isClearTextForHub(serverUrl, url)) return false
  const known = electedByHub.get(hub.origin)
  if (known === undefined) electedByHub.set(hub.origin, new Set([elected.origin]))
  else known.add(elected.origin)
  return true
}

/** Forget every election: the hub changed, or the session ended. */
export function clearElectedOrigins(): void {
  electedByHub.clear()
}

/**
 * May a request to `url` carry the sign-in of the hub connected at `serverUrl`?
 * Yes on that hub's origin and on an origin elected for it; no anywhere else,
 * for an unparseable address and with no hub. A relative address is the page's
 * own (web); off-browser it has no origin and gets none.
 */
export function mayCarryHubCredential(serverUrl: string | null, url: string): boolean {
  if (serverUrl === null) return false
  const target = parse(url, snapshotPageOrigin() ?? undefined)
  const hub = parse(serverUrl)
  if (target === null || hub === null) return false
  if (isHubOrigin(serverUrl, target.origin)) return true
  return electedByHub.get(hub.origin)?.has(target.origin) === true
}

const CREDENTIAL_HEADER = 'authorization'

/**
 * The headers a request to `url` may carry: all of them where
 * {@link mayCarryHubCredential} says yes, and everywhere else all but the
 * credential (`Authorization`, any case). An address on another origin, even
 * one the hub itself handed out, is fetched without it.
 */
export function headersForOrigin(serverUrl: string | null, url: string, headers: RequestHeaders | undefined): Record<string, string> {
  if (headers === undefined) return {}
  if (mayCarryHubCredential(serverUrl, url)) return { ...headers }
  return Object.fromEntries(Object.entries(headers).filter(([name]) => name.toLowerCase() !== CREDENTIAL_HEADER))
}
