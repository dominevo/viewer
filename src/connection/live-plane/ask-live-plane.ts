/**
 * ask-live-plane: one question to a hub, whether it offers the live connection of its own (planning#1368). The app asks
 * it (`live-plane.ts`), and so does a player page that has no app around it, for which this file imports nothing.
 *
 * The hub answers a signed GET on the route of the socket: 204, or 404 with `{"reason":"switched-off"}`. Anything that
 * is not an answer of the hub's own is `unknown`.
 */

/** `MEDIA_SOCKET_ROUTE` of `@dominevo/types/media-protocol`, whose schemas the app's own bundle does without. */
export const LIVE_SOCKET = { addonId: 'stream-broker', prefix: 'live-ws' } as const

export const LIVE_PLANE_ASK_MAX_MS = 5_000
/** How long a ticket waits for the hub's word. The page gives it 1.5 s in all. */
export const LIVE_PLANE_WAIT_MS = 1_000

/** `off`: the hub's own word. `missing`: it has none. `unknown`: it did not say, or it may be starting. */
export type LivePlane = 'offered' | 'off' | 'missing' | 'unknown'

export type LiveRequest = (url: string, init?: RequestInit) => Promise<Response>

export const livePlaneUrl = (hubUrl: string): string =>
  `${hubUrl.replace(/\/+$/, '')}/addon/${LIVE_SOCKET.addonId}/${LIVE_SOCKET.prefix}`

async function planeOf(response: Response): Promise<LivePlane> {
  if (response.status === 204) return 'offered'
  // A hub without the route answers a page of its own.
  if (response.status === 200) return 'missing'
  if (response.status !== 404) return 'unknown'
  const body: unknown = await response.json().catch(() => null)
  const reason: unknown = Reflect.get(Object(body), 'reason')
  if (reason === undefined) return 'missing'
  return reason === 'switched-off' ? 'off' : 'unknown'
}

/**
 * @param headers with the login; whoever asks decides whether this address may have it.
 * @param maxMs after which it counts as not said.
 */
export async function askPlaneAt(
  hubUrl: string,
  headers: Readonly<Record<string, string>>,
  request: LiveRequest,
  maxMs = LIVE_PLANE_ASK_MAX_MS,
): Promise<LivePlane> {
  const limit = new AbortController()
  const timer = setTimeout(() => limit.abort(), maxMs)
  try {
    return await planeOf(
      await request(livePlaneUrl(hubUrl), { method: 'GET', cache: 'no-store', headers, signal: limit.signal }),
    )
  } catch {
    // Down, late, or an answer that says nothing.
    return 'unknown'
  } finally {
    clearTimeout(timer)
  }
}
