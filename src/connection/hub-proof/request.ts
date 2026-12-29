/**
 * Ask an address for the proof of the hub behind it. The request carries nothing of the person: no cookie, no session,
 * no token. Only a 200 from the very address that was dialled is an answer; `check.ts` decides what it is worth.
 * One half of `prove-hub.ts`, for that file only.
 */
import type { HubProofAsked } from './check.js'
import type { HubNonces } from './nonce.js'
import { hubOrigin, type HubOriginRefusal } from './origin.js'
import { withTimeLimit } from './time-limit.js'
import { HUB_PROOF_PATH, HubProofRefusalSchema, type HubProofRefusalWord } from './wire.js'

/** A proof has about 200. */
export const MAX_PROOF_BYTES = 2_048
/** For the whole exchange, the body included. */
export const PROOF_TIME_LIMIT_MS = 5_000
/** A hub counts requests over seconds: a longer wait is not believed. */
export const MAX_RETRY_AFTER_SECONDS = 60

export interface HubProofRequestInit {
  readonly method: 'GET'
  readonly credentials: 'omit'
  /** Not `error`: every engine reports that one as a plain network failure. */
  readonly redirect: 'manual'
  readonly headers: Record<string, string>
  readonly signal: AbortSignal
}

/** The part of a `Response` that is read here. */
export interface HubProofResponse {
  readonly status: number
  readonly url: string
  readonly redirected: boolean
  readonly type: string
  readonly headers: { get(name: string): string | null }
  /** Absent where the engine cannot give a body piece by piece: nothing would limit its size there. */
  readonly body: ReadableStream<Uint8Array> | null | undefined
}

/** The app's `fetch`. */
export type HubProofFetch = (url: string, init: HubProofRequestInit) => Promise<HubProofResponse>

export interface HubProofRequestDeps {
  readonly fetch: HubProofFetch
  readonly nonces: HubNonces
}

export type HubProofAnswer =
  /** Not a proof yet. The nonce in `asked` is still awaited: `checkHubProof` takes it. */
  | { readonly answered: true; readonly asked: HubProofAsked; readonly body: string }
  | { readonly answered: false; readonly reason: 'address'; readonly why: HubOriginRefusal }
  /** The secure random source of the device failed: nothing was sent. */
  | { readonly answered: false; readonly reason: 'no-random' }
  /** `no-answer`: no response came. `cut-off`: it broke off. The text of the platform is dropped: it can name the address. */
  | { readonly answered: false; readonly reason: 'unreachable'; readonly why: 'no-answer' | 'cut-off' }
  | HubProofRefused
  | { readonly answered: false; readonly reason: 'timeout' | 'redirect' | 'too-large' | 'no-body' }

export interface HubProofRefused {
  readonly answered: false
  readonly reason: 'refused'
  readonly status: number
  /** Why, when the hub said it in a word this version knows. */
  readonly word: HubProofRefusalWord | null
  /** With a 429 that says it in whole seconds: 1 to `MAX_RETRY_AFTER_SECONDS`. */
  readonly retryAfterSeconds: number | null
}

async function readPieces(body: ReadableStream<Uint8Array>): Promise<string | null> {
  const reader = body.getReader()
  const bytes = new Uint8Array(MAX_PROOF_BYTES)
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return new TextDecoder().decode(bytes.subarray(0, length))
    if (length + value.length > MAX_PROOF_BYTES) {
      // The answer is refused already: how the rest ends does not matter.
      reader.cancel().catch(() => undefined)
      return null
    }
    bytes.set(value, length)
    length += value.length
  }
}

/** The body, or why there is none to use. */
async function readBody({ headers, body }: HubProofResponse): Promise<{ readonly text: string } | 'no-body' | 'too-large'> {
  if (body == null) return 'no-body'
  if (Number(headers.get('content-length')) > MAX_PROOF_BYTES) return 'too-large'
  const text = await readPieces(body)
  return text === null ? 'too-large' : { text }
}

function refusalWord(body: string): HubProofRefusalWord | null {
  try {
    return HubProofRefusalSchema.safeParse(JSON.parse(body)).data?.error ?? null
  } catch {
    return null
  }
}

function retryAfterSeconds(header: string | null): number | null {
  if (header === null || !/^\d+$/.test(header)) return null
  return Math.min(Math.max(Number(header), 1), MAX_RETRY_AFTER_SECONDS)
}

/** A phone hands over the 3xx itself; a browser only says that there was one, without its status. */
const isRedirect = ({ status, type, redirected }: HubProofResponse): boolean =>
  redirected || type === 'opaqueredirect' || status === 0 || (status >= 300 && status < 400)

/** An engine that followed one all the same shows it in the address of the answer. */
const cameFrom = (response: HubProofResponse, endpoint: string): boolean => response.url.split('?')[0] === endpoint

async function readAnswer(asked: HubProofAsked, response: HubProofResponse): Promise<HubProofAnswer> {
  const { status, headers } = response
  const body = await readBody(response)
  if (status !== 200) {
    return {
      answered: false,
      reason: 'refused',
      status,
      word: typeof body === 'string' ? null : refusalWord(body.text),
      retryAfterSeconds: status === 429 ? retryAfterSeconds(headers.get('retry-after')) : null,
    }
  }
  return typeof body === 'string' ? { answered: false, reason: body } : { answered: true, asked, body: body.text }
}

async function exchange(asked: HubProofAsked, fetch: HubProofFetch, signal: AbortSignal): Promise<HubProofAnswer> {
  const endpoint = `${asked.origin}${HUB_PROOF_PATH}`
  let response: HubProofResponse
  try {
    // No `cache` option: one of the engines answers it with an extra query field. The nonce makes each URL new anyway.
    response = await fetch(`${endpoint}?n=${asked.nonce}&o=${encodeURIComponent(asked.origin)}`, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'manual',
      headers: { Accept: 'application/json' },
      signal,
    })
  } catch {
    return { answered: false, reason: 'unreachable', why: 'no-answer' }
  }
  if (isRedirect(response) || !cameFrom(response, endpoint)) return { answered: false, reason: 'redirect' }
  try {
    return await readAnswer(asked, response)
  } catch {
    return { answered: false, reason: 'unreachable', why: 'cut-off' }
  }
}

function issueNonce(nonces: HubNonces): string | null {
  try {
    return nonces.issue()
  } catch {
    return null
  }
}

export async function askHubForProof(address: string, { fetch, nonces }: HubProofRequestDeps): Promise<HubProofAnswer> {
  const dialled = hubOrigin(address)
  if (!dialled.ok) return { answered: false, reason: 'address', why: dialled.reason }
  const nonce = issueNonce(nonces)
  if (nonce === null) return { answered: false, reason: 'no-random' }
  const asked: HubProofAsked = { origin: dialled.origin, nonce }
  const controller = new AbortController()
  const late: HubProofAnswer = { answered: false, reason: 'timeout' }
  const answer = await withTimeLimit(PROOF_TIME_LIMIT_MS, late, () => exchange(asked, fetch, controller.signal))
  // Always, not only when it is late: on a phone this alone ends a transfer nobody reads. The answer is settled by now.
  controller.abort()
  if (!answer.answered) nonces.take(nonce)
  return answer
}
