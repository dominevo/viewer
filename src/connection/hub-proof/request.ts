/**
 * Ask an address for the proof of the hub behind it. The request carries nothing of the person: no cookie, no session,
 * no token. Only a 200 from the very address that was dialled is an answer; `check.ts` decides what it is worth.
 */
import type { HubProofAsked } from './check.js'
import type { HubNonces } from './nonce.js'
import { hubOrigin, type HubOriginRefusal } from './origin.js'
import { HUB_PROOF_PATH, HubProofRefusalSchema, type HubProofRefusalWord } from './wire.js'

/** A proof has about 200. */
export const MAX_PROOF_BYTES = 2_048
/** For the whole exchange, the body included. */
export const PROOF_TIME_LIMIT_MS = 5_000

export interface HubProofRequestInit {
  readonly method: 'GET'
  readonly credentials: 'omit'
  readonly redirect: 'error'
  readonly headers: Record<string, string>
  readonly signal: AbortSignal
}

/** The part of a `Response` that is read here. */
export interface HubProofResponse {
  readonly status: number
  readonly url: string
  readonly redirected: boolean
  readonly headers: { get(name: string): string | null }
  /** `null` also where the engine cannot give a body piece by piece. */
  readonly body: ReadableStream<Uint8Array> | null
  text(): Promise<string>
}

/** The app's `fetch`. */
export type HubProofFetch = (url: string, init: HubProofRequestInit) => Promise<HubProofResponse>

export interface HubProofRequestDeps {
  readonly fetch: HubProofFetch
  readonly nonces: HubNonces
}

export type HubProofAnswer =
  /** The nonce in `asked` is still awaited: `checkHubProof` takes it. */
  | { readonly ok: true; readonly asked: HubProofAsked; readonly body: string }
  | { readonly ok: false; readonly reason: 'address'; readonly why: HubOriginRefusal }
  | { readonly ok: false; readonly reason: 'unreachable'; readonly error: string }
  /** `word`: why, when the hub said it in a word this version knows. */
  | { readonly ok: false; readonly reason: 'refused'; readonly status: number; readonly word: HubProofRefusalWord | null }
  | { readonly ok: false; readonly reason: 'timeout' | 'redirect' | 'too-large' }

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

/** The body, or `null` when it is over the limit. */
async function readBody(response: HubProofResponse): Promise<string | null> {
  if (Number(response.headers.get('content-length')) > MAX_PROOF_BYTES) return null
  if (response.body !== null) return readPieces(response.body)
  const text = await response.text()
  return text.length > MAX_PROOF_BYTES ? null : text
}

function refusalWord(body: string | null): HubProofRefusalWord | null {
  if (body === null) return null
  try {
    return HubProofRefusalSchema.safeParse(JSON.parse(body)).data?.error ?? null
  } catch {
    return null
  }
}

/** Not every engine obeys `redirect: 'error'`, so the address of the answer is compared too. */
const cameFrom = (response: HubProofResponse, endpoint: string): boolean =>
  !response.redirected && response.url.split('?')[0] === endpoint

async function exchange(asked: HubProofAsked, fetch: HubProofFetch, signal: AbortSignal): Promise<HubProofAnswer> {
  const endpoint = `${asked.origin}${HUB_PROOF_PATH}`
  try {
    // No `cache` option: one of the engines answers it with an extra query field. The nonce makes each URL new anyway.
    const response = await fetch(`${endpoint}?n=${asked.nonce}&o=${encodeURIComponent(asked.origin)}`, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      headers: { Accept: 'application/json' },
      signal,
    })
    if (!cameFrom(response, endpoint)) return { ok: false, reason: 'redirect' }
    const body = await readBody(response)
    if (response.status !== 200) return { ok: false, reason: 'refused', status: response.status, word: refusalWord(body) }
    return body === null ? { ok: false, reason: 'too-large' } : { ok: true, asked, body }
  } catch (error: unknown) {
    return { ok: false, reason: 'unreachable', error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }
  }
}

/** Rejects only when the secure random source of the device fails: nothing was sent then. */
export async function askHubForProof(address: string, { fetch, nonces }: HubProofRequestDeps): Promise<HubProofAnswer> {
  const dialled = hubOrigin(address)
  if (!dialled.ok) return { ok: false, reason: 'address', why: dialled.reason }
  const asked: HubProofAsked = { origin: dialled.origin, nonce: nonces.issue() }
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<HubProofAnswer>((resolve) => {
    timer = setTimeout(() => {
      resolve({ ok: false, reason: 'timeout' })
      controller.abort()
    }, PROOF_TIME_LIMIT_MS)
  })
  const answer = await Promise.race([timeout, exchange(asked, fetch, controller.signal)])
  clearTimeout(timer)
  if (!answer.ok) nonces.take(asked.nonce)
  return answer
}
