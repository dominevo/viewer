/**
 * live-plane: whether the connected hub offers the live connection of its own (planning#1368), known before the first
 * view opens. One question per connection to a hub (`use-live-plane-question.ts`), remembered until the next one. Not
 * known is not a "no": the view then opens there, and tries again when it fails.
 */
import { create } from 'zustand'

import { headersForOrigin } from '../connection/trusted-origins.js'
import { log } from '../lib/logger.js'

const SCOPE = 'live:plane'

/** `MEDIA_SOCKET_ROUTE` of `@dominevo/types/media-protocol`, whose schemas the app's own bundle does without. */
export const LIVE_SOCKET = { addonId: 'stream-broker', prefix: 'live-ws' } as const

export const LIVE_PLANE_ASK_MAX_MS = 5_000
/** How long a view that opens waits for an answer on its way. The page gives its ticket 1.5 s in all. */
export const LIVE_PLANE_WAIT_MS = 1_000

export type LivePlane = 'offered' | 'off' | 'unknown'

interface LivePlaneState {
  readonly plane: LivePlane
}
export const useLivePlaneStore = create<LivePlaneState>(() => ({ plane: 'unknown' }))

let asking: Promise<void> | null = null
/** A ticket was refused on this connection because the hub has no such route. */
let hasNoRoute = false

async function planeOf(response: Response): Promise<LivePlane> {
  // Only 204: a hub without the route answers a page of its own, with 200.
  if (response.status === 204) return 'offered'
  if (response.status !== 404) return 'unknown'
  const body: unknown = await response.json()
  return Reflect.get(Object(body), 'reason') === 'switched-off' ? 'off' : 'unknown'
}

export async function askLivePlane(
  hubUrl: string,
  token: string | null,
  request: (url: string, init?: RequestInit) => Promise<Response> = fetch,
): Promise<LivePlane> {
  const url = `${hubUrl.replace(/\/+$/, '')}/addon/${LIVE_SOCKET.addonId}/${LIVE_SOCKET.prefix}`
  const headers = token === null ? {} : headersForOrigin(hubUrl, url, { Authorization: `Bearer ${token}` })
  const limit = new AbortController()
  const timer = setTimeout(() => limit.abort(), LIVE_PLANE_ASK_MAX_MS)
  try {
    return await planeOf(await request(url, { method: 'GET', cache: 'no-store', headers, signal: limit.signal }))
  } catch {
    // Down, late, or an answer that says nothing.
    return 'unknown'
  } finally {
    clearTimeout(timer)
  }
}

/** A connection to the hub begins. @returns says that it ended: what is known stays, an answer on its way is dropped. */
export function learnLivePlane(ask: () => Promise<LivePlane>): () => void {
  hasNoRoute = false
  const question = ask().then((plane) => {
    if (asking !== question) return
    asking = null
    log.info(SCOPE, 'what the hub says of its live connection', { plane })
    if (plane !== 'unknown' || !hasNoRoute) useLivePlaneStore.setState({ plane })
  })
  asking = question
  return () => {
    if (asking === question) asking = null
  }
}

/** Another hub, or WebRTC chosen. */
export function forgetLivePlane(): void {
  asking = null
  hasNoRoute = false
  useLivePlaneStore.setState({ plane: 'unknown' })
}

/** A ticket was refused for want of a route. @returns whether that is this hub's word, and not one that restarts. */
export function learnNoRoute(): boolean {
  if (useLivePlaneStore.getState().plane === 'offered') return false
  hasNoRoute = true
  useLivePlaneStore.setState({ plane: 'off' })
  return true
}

/** For a view that opens. It waits for an answer on its way, and not long. */
export async function isLivePlaneOff(): Promise<boolean> {
  const known = useLivePlaneStore.getState().plane
  if (known === 'unknown' && asking !== null) {
    let timer: ReturnType<typeof setTimeout> | undefined
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, LIVE_PLANE_WAIT_MS)
    })
    await Promise.race([asking, limit])
    clearTimeout(timer)
  }
  return useLivePlaneStore.getState().plane === 'off'
}
