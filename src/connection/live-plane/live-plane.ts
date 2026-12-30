/**
 * live-plane: whether the connected hub offers the live connection of its own (planning#1368), known before a view opens
 * and asked again when one is refused. It never changes how a view is carried, only what is said of one without a picture.
 *
 * The hub answers a signed GET on the route of the socket: 204, or 404 with `{"reason":"switched-off"}`. A hub that
 * answers and has no such route is starting, or is older: which, only time tells. Anything else is no answer, and what is
 * known then stays.
 */
import { create } from 'zustand'

import { headersForOrigin } from '../trusted-origins.js'
import { log } from '../../lib/logger.js'

const SCOPE = 'live:plane'

/** `MEDIA_SOCKET_ROUTE` of `@dominevo/types/media-protocol`, whose schemas the app's own bundle does without. */
export const LIVE_SOCKET = { addonId: 'stream-broker', prefix: 'live-ws' } as const

export const LIVE_PLANE_ASK_MAX_MS = 5_000
/** How long a ticket waits for the hub's word. The page gives it 1.5 s in all. */
export const LIVE_PLANE_WAIT_MS = 1_000

/** A hub that starts has all of its routes by then. */
const MISSING_AFTER_MS = 45_000

/** `off`: the hub's own word. `missing`: it has none. `unknown`: it did not say, or it may be starting. */
export type LivePlane = 'offered' | 'off' | 'missing' | 'unknown'

interface LivePlaneState {
  readonly plane: LivePlane
}
export const useLivePlaneStore = create<LivePlaneState>(() => ({ plane: 'unknown' }))

/** Between two questions, one for all views, until the hub offers it. */
const PAUSES_MS = [1_000, 2_000, 4_000, 8_000, 16_000] as const
const PAUSE_MAX_MS = 20_000

/** How this hub is asked. `null`: the app is not connected to one. */
let question: (() => Promise<LivePlane>) | null = null
let asking: Promise<LivePlane> | null = null
/** What the hub said last, also where that does not change what is known. */
let said: LivePlane = 'unknown'
let withoutIt = 0
/** Since when every answer is that there is no such route. */
let missingSince: number | null = null
let notBefore = 0
let timer: ReturnType<typeof setTimeout> | null = null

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

function stopWaiting(): void {
  if (timer !== null) clearTimeout(timer)
  timer = null
}

/** What an answer comes to, with the ones before it. */
function believed(answer: LivePlane): LivePlane {
  if (answer !== 'missing') {
    missingSince = null
    return answer
  }
  missingSince ??= Date.now()
  const { plane } = useLivePlaneStore.getState()
  if (plane === 'missing') return 'missing'
  // A hub that offered it is not an older one.
  return plane === 'offered' || Date.now() - missingSince < MISSING_AFTER_MS ? 'unknown' : 'missing'
}

function heard(plane: LivePlane): void {
  said = plane
  const pauseMs = PAUSES_MS[withoutIt] ?? PAUSE_MAX_MS
  // A hub that starts has all of its routes within the minute. After that, whoever needs it asks.
  const isStarting = plane === 'unknown' && withoutIt <= PAUSES_MS.length
  withoutIt = plane === 'offered' ? 0 : withoutIt + 1
  notBefore = Date.now() + (plane === 'offered' ? PAUSES_MS[0] : pauseMs)
  if (isStarting) timer = setTimeout(() => void askNow(), pauseMs)
  // Not said is not a "no": a hub that offered it is starting again.
  if (plane === 'unknown' && useLivePlaneStore.getState().plane === 'offered') return
  useLivePlaneStore.setState({ plane })
}

function askNow(): Promise<LivePlane> {
  stopWaiting()
  if (question === null) return Promise.resolve(said)
  const answer = question().then((word) => {
    if (asking !== answer) return said
    asking = null
    const plane = believed(word)
    log.info(SCOPE, 'what the hub says of its live connection', { plane })
    heard(plane)
    return plane
  })
  asking = answer
  return answer
}

/** A connection to the hub begins. @returns says that it ended: what is known stays, an answer on its way is dropped. */
export function learnLivePlane(ask: () => Promise<LivePlane>): () => void {
  question = ask
  withoutIt = 0
  missingSince = null
  void askNow()
  return () => {
    if (question !== ask) return
    question = null
    asking = null
    stopWaiting()
  }
}

/** Another hub, or WebRTC chosen. */
export function forgetLivePlane(): void {
  question = null
  asking = null
  said = 'unknown'
  withoutIt = 0
  missingSince = null
  notBefore = 0
  stopWaiting()
  useLivePlaneStore.setState({ plane: 'unknown' })
}

/** A view needs it. All of them share the question, and the pause before it. @returns what the hub said last. */
export function askLivePlaneAgain(): Promise<LivePlane> {
  if (asking !== null) return asking
  return Date.now() < notBefore ? Promise.resolve(said) : askNow()
}
