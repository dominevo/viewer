/**
 * The ONE way to hand a hub address to `expo-image`.
 *
 * ## Why this is a function and not two lines at each call site
 *
 * A tile that points at the right URL without the session token gets a 401,
 * and expo-image reports that as a plain `onError` — a black square with
 * nothing to read. On 2026-09-21 every clip still went out bare, because the
 * credential was taken from a variable that is also gated on the event-media
 * `uri`, which a native clip card does not have. 61 asks, 61 failures, on an
 * address that answers 200 to a request carrying the token.
 *
 * `EventThumb` renders three different images — a served still, a minted one,
 * a track's media — and the operator's question was the right one: *"why is a
 * clip thumbnail so hard when we show track images everywhere?"* It should be
 * the same thing from a different addon, and it now is: one resolver decides
 * the shape, and no call site re-derives the credential.
 *
 * A `data:` URI carries its bytes and needs no header; attaching one there
 * would be a credential handed to something that never asks a server.
 *
 * ## Which address gets it
 *
 * The address may come from a hub answer as an absolute URL, so the header is
 * decided HERE, where it is built, by the rule every surface asks
 * (`mayCarryHubCredential`): the connected hub or an address elected for it.
 * Any other address is still drawn, without the credential.
 */
import { mayCarryHubCredential } from '../../../connection/trusted-origins.js'

export interface HubImageSource {
  readonly uri: string
  readonly headers?: Record<string, string>
}

/**
 * The credential header for a request to `uri`, or `undefined` when it gets
 * none: no address, no token, a `data:` URI, or an address that is neither the
 * connected hub (`serverUrl`) nor elected for it.
 */
export function hubRequestHeaders(uri: string | null, token: string | null, serverUrl: string | null): Record<string, string> | undefined {
  if (uri === null || token === null || token.length === 0 || uri.startsWith('data:')) return undefined
  return mayCarryHubCredential(serverUrl, uri) ? { Authorization: `Bearer ${token}` } : undefined
}

/**
 * @param uri absolute URL, or a `data:` URI.
 * @param token the session token, or `null` when there is none yet.
 * @param serverUrl the connected hub, or `null` when there is none.
 */
export function hubImageSource(uri: string, token: string | null, serverUrl: string | null): HubImageSource {
  const headers = hubRequestHeaders(uri, token, serverUrl)
  return headers === undefined ? { uri } : { uri, headers }
}
