import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHubNonces, HUB_NONCE_LIFE_MS, type HubNonces } from '../nonce.js'
import {
  askHubForProof, MAX_PROOF_BYTES, PROOF_TIME_LIMIT_MS,
  type HubProofFetch, type HubProofRequestInit, type HubProofResponse,
} from '../request.js'

const NONCE = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8'
const PROOF_URL = `http://hub.local:4480/api/hub-proof?n=${NONCE}&o=http%3A%2F%2Fhub.local%3A4480`
const ASKED = { origin: 'http://hub.local:4480', nonce: NONCE }

/** The app's own `fetch` fits the port as it is. */
const systemFetch: HubProofFetch = fetch

const createNonces = (): HubNonces =>
  createHubNonces({ randomBytes: (length) => Uint8Array.from({ length }, (_, i) => i), monotonicNow: () => 0 })

interface Answer {
  readonly status?: number
  readonly url?: string
  readonly redirected?: boolean
  readonly body?: string
  readonly headers?: Record<string, string>
}

/** A `Response` has no URL of its own, so the parts that matter are given by hand. */
function answer({ status = 200, url = PROOF_URL, redirected = false, body = '{}', headers }: Answer): HubProofResponse {
  const response = new Response(body, { status, headers })
  return { status, url, redirected, headers: response.headers, body: response.body, text: () => response.text() }
}

/** An engine whose responses cannot be read piece by piece. */
const withoutStream = (response: HubProofResponse): HubProofResponse => ({ ...response, body: null })

const ask = (fetch: HubProofFetch, nonces: HubNonces = createNonces(), address = 'HTTP://Hub.local:4480/viewer'): ReturnType<typeof askHubForProof> =>
  askHubForProof(address, { fetch, nonces })

describe('askHubForProof', () => {
  it('asks the origin it dials, and hands back what it sent with the answer', async () => {
    const calls: { url: string; init: HubProofRequestInit }[] = []
    const nonces = createNonces()
    const result = await ask((url, init) => { calls.push({ url, init }); return Promise.resolve(answer({ body: '{"v":1}' })) }, nonces)
    expect(result).toEqual({ ok: true, asked: ASKED, body: '{"v":1}' })
    expect(calls.map((call) => call.url)).toEqual([PROOF_URL])
    expect(nonces.take(NONCE)).toBe(true)
  })

  it('carries nothing that says who asks, and follows no redirect', async () => {
    const fetch = vi.fn<HubProofFetch>(() => Promise.resolve(answer({})))
    await ask(fetch)
    expect(fetch.mock.calls[0]?.[1]).toEqual({
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      headers: { Accept: 'application/json' },
      signal: expect.any(AbortSignal),
    })
  })

  it('does not dial an address it cannot spell', async () => {
    const fetch = vi.fn<HubProofFetch>(() => Promise.resolve(answer({})))
    const nonces = createNonces()
    expect(await ask(fetch, nonces, 'https://user@hub.local')).toEqual({ ok: false, reason: 'address', why: 'user-info' })
    expect(fetch).not.toHaveBeenCalled()
    expect(nonces.waiting()).toBe(0)
  })

  it.each<[string, Answer]>([
    ['that says so', { redirected: true }],
    ['that shows only in the origin of the answer', { url: PROOF_URL.replace('hub.local:4480/', 'other.local:4480/') }],
    ['that shows only in the scheme', { url: PROOF_URL.replace('http://', 'https://') }],
    ['that shows only in the path', { url: PROOF_URL.replace('/api/hub-proof', '/api/other') }],
    ['that cannot be ruled out', { url: '' }],
  ])('refuses an answer after a redirect %s', async (_name, given) => {
    const nonces = createNonces()
    expect(await ask(() => Promise.resolve(answer({ ...given, status: 200 })), nonces)).toEqual({ ok: false, reason: 'redirect' })
    expect(nonces.waiting()).toBe(0)
  })

  it.each([
    [400, 'not-my-address'],
    [403, 'wrong-way-in'],
    [429, 'rate-limited'],
    [503, 'not-ready'],
    [503, 'identity-unavailable'],
  ])('gives the word of a refusal: %i %s', async (status, word) => {
    const nonces = createNonces()
    const result = await ask(() => Promise.resolve(answer({ status, body: JSON.stringify({ v: 1, error: word }) })), nonces)
    expect(result).toEqual({ ok: false, reason: 'refused', status, word })
    expect(nonces.waiting()).toBe(0)
  })

  it.each([
    [201, '{"v":1}'],
    [404, '<html></html>'],
    [404, ''],
    [403, '{"v":1,"error":"something-new"}'],
    [403, '{"v":2,"error":"wrong-way-in"}'],
    [302, ''],
    [500, 'x'.repeat(MAX_PROOF_BYTES + 1)],
  ])('refuses %i without a word it knows', async (status, body) => {
    expect(await ask(() => Promise.resolve(answer({ status, body })))).toEqual({ ok: false, reason: 'refused', status, word: null })
  })

  it.each<[string, (response: HubProofResponse) => HubProofResponse]>([
    ['piece by piece', (response) => response],
    ['at once', withoutStream],
  ])('takes a body of the limit and refuses one byte more, read %s', async (_name, shape) => {
    const full = 'x'.repeat(MAX_PROOF_BYTES)
    expect(await ask(() => Promise.resolve(shape(answer({ body: full }))))).toEqual({ ok: true, asked: ASKED, body: full })
    expect(await ask(() => Promise.resolve(shape(answer({ body: `${full}x` }))))).toEqual({ ok: false, reason: 'too-large' })
  })

  it('stops reading at the limit', async () => {
    let sent = 0
    const cancel = vi.fn()
    const body = new ReadableStream<Uint8Array>({
      pull: (controller) => { sent += 1; controller.enqueue(new Uint8Array(1_024)) },
      cancel,
    })
    expect(await ask(() => Promise.resolve({ ...answer({}), body }))).toEqual({ ok: false, reason: 'too-large' })
    expect(sent).toBeLessThan(6)
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('does not read a body that announces more than the limit', async () => {
    const text = vi.fn(() => Promise.resolve('{}'))
    const response = { ...withoutStream(answer({ headers: { 'content-length': String(MAX_PROOF_BYTES + 1) } })), text }
    expect(await ask(() => Promise.resolve(response))).toEqual({ ok: false, reason: 'too-large' })
    expect(text).not.toHaveBeenCalled()
  })

  it('says why nothing came', async () => {
    const nonces = createNonces()
    expect(await ask(() => Promise.reject(new TypeError('Network request failed')), nonces)).toEqual({
      ok: false, reason: 'unreachable', error: 'TypeError: Network request failed',
    })
    expect(nonces.waiting()).toBe(0)
    expect(await ask(() => { throw new Error('at once') })).toEqual({ ok: false, reason: 'unreachable', error: 'Error: at once' })
  })

  describe('the time limit', () => {
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    it('is shorter than the life of a nonce', () => {
      expect(PROOF_TIME_LIMIT_MS).toBeLessThan(HUB_NONCE_LIFE_MS)
    })

    it('ends a request that hangs, also when the engine does not listen to the signal', async () => {
      const signals: AbortSignal[] = []
      const nonces = createNonces()
      const result = ask((_url, { signal }) => { signals.push(signal); return new Promise(() => {}) }, nonces)
      await vi.advanceTimersByTimeAsync(PROOF_TIME_LIMIT_MS)
      expect(await result).toEqual({ ok: false, reason: 'timeout' })
      expect(signals.map((signal) => signal.aborted)).toEqual([true])
      expect(nonces.waiting()).toBe(0)
    })

    it('says timeout when the engine does listen', async () => {
      const result = ask((_url, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => { reject(new Error('Aborted')) })
      }))
      await vi.advanceTimersByTimeAsync(PROOF_TIME_LIMIT_MS)
      expect(await result).toEqual({ ok: false, reason: 'timeout' })
    })

    it('covers the body too', async () => {
      const body = new ReadableStream<Uint8Array>({})
      const result = ask(() => Promise.resolve({ ...answer({}), body }))
      await vi.advanceTimersByTimeAsync(PROOF_TIME_LIMIT_MS)
      expect(await result).toEqual({ ok: false, reason: 'timeout' })
    })

    it('leaves no timer behind', async () => {
      await ask(() => Promise.resolve(answer({})))
      await ask(() => Promise.reject(new Error('no')))
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  it('takes the fetch of the system as it is', () => {
    expect(systemFetch).toBe(fetch)
  })
})
